"""Record measured inputs, recompute quality outcomes, and invalidate prior reviews."""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import math
from .quality import QualityError, check_training, invalidate_atr
from .bio_science_math import mass_balance, control_chart, stability, js_fixed
from .v3_enterprise_math import GOLDEN_BATCH, cleaning_maco, cold_chain, golden_batch_review


def require(ok, message, code=422, updated=None):
    if not ok:
        raise QualityError(code, message, updated)


def num(body, key, minimum=None, maximum=None, integer=False):
    v=body.get(key)
    require(type(v) in ((int,) if integer else (float,int)) and abs(v) <= 1e18 and math.isfinite(v), "Invalid number: "+key)
    require((minimum is None or v>=minimum) and (maximum is None or v<=maximum), "Outside permitted range: "+key)
    return v


def field(body,key):
    s=body.get(key)
    require(isinstance(s,str) and 0<len(s.strip())<=2000,"Missing or invalid "+key)
    return s.strip()


def find(rows, key, val):
    for row in rows:
        if row.get(key)==val:
            return row
    raise QualityError(404,"Record not found")


def update_numeric(record,body,limits):
    require(bool(body) and not set(body)-set(limits),"Unsupported or missing fields")
    for k in body:
        record[k]=num(body,k,*limits[k])


def ipc_accepted(s):
    kind=s["step_kind"]
    if kind=="low_ph_vi":
        return 0 <= s.get("vi_ph",-1) <= 3.6 and s.get("vi_hold_minutes",0)>=60
    if kind=="ufdf_fill":
        return s.get("filter_bubble_point_mbar",0)>=3450
    if kind=="elution_ph":
        return s["par_min"]<=s["numeric_reading"]<=s["par_max"]
    return kind=="standard"


def assure_role(role, *allowed):
    require(role in allowed,"Not permitted for this role",403)


def a280_concentration(absorbance, dilution, coefficient):
    require(coefficient and coefficient > 0, "Missing locked extinction coefficient", 409)
    return js_fixed(absorbance * dilution / coefficient, 2)


def apply(program,path,body,actor,role):
    p=deepcopy(program)
    c,m,q=p["cmc"],p["manufacturing"],p["qc"]
    seg=path.split("/")
    if path=="discovery/lock":
        assure_role(role,"scientist")
        require(not set(body)-{"variant_id","rationale"},"Only an existing record may be signed")
        variant=find(p["discovery"]["variants"],"variant_id",field(body,"variant_id"))
        profile=variant["biophysics"]
        blockers=[str(h["motif"]) for h in profile["liabilities"] if h["severity"]=="blocker"]
        require(not blockers,"Reviewed reference record blocked: "+", ".join(blockers),409)
        require(variant["passes_redlines"] and variant["hmw_agg_pct"]<=2.5 and variant["tm_celsius"]>=60,
                "Record blocked by its reviewed quality profile",409)
        document=(variant["vh_sequence"]+"|"+variant["vl_sequence"]).encode()
        p["discovery"].update(selected_variant_id=variant["variant_id"],sequence_lock_hash=sha256(document).hexdigest(),
                              locked_e01_percent=profile["e01_percent"],locked_by=actor,locked_at=datetime.now(timezone.utc).isoformat())
        for step in m["steps"]:
            if step["step_kind"] == "ufdf_fill" and step["status"] == "pending" and not step.get("verifier_name"):
                a, d = step.get("a280_reading"), step.get("dilution_factor")
                if a is not None and d is not None and d > 0:
                    step["computed_conc_mg_ml"] = a280_concentration(a, d, profile["e01_percent"])
        c["tech_transfer_frozen"]=False
    elif path=="cmc/formulation":
        assure_role(role,"scientist")
        # Uses only the fixed, previously characterized reference specimen in the dossier.
        variant=find(p["discovery"]["variants"],"variant_id",p["discovery"]["selected_variant_id"])
        profile=variant["biophysics"]
        form=c["formulation"]
        limits={k:(0,1e4) for k in ("buffer_mm","sucrose_mm","nacl_mm","arginine_mm","protein_conc_mg_ml")}
        limits.update(ph=(0,14),ps80_pct=(0,100))
        update_numeric(form,body,limits)
        charge=min(profile["charge_curve"],key=lambda point:abs(point["ph"]-form["ph"]))["net_charge"]
        stability_factor=max(.4,min(1.6,abs(charge)/22))
        osm=math.floor(form["buffer_mm"]*1.15+form["sucrose_mm"]*1.03+form["nacl_mm"]*1.86+
                       form["arginine_mm"]*1.82+form["protein_conc_mg_ml"]*.08+.5)
        k=(.0145+max(0,profile["max_cdr_hydrophobic_patch"]-1.4)*.0045)*(1.28-stability_factor*.28)*(1-min(.42,form["arginine_mm"]/180))
        visc=round(min(85,max(1.1,1.05*math.exp(min(10,k*form["protein_conc_mg_ml"])))),1)
        c["formulation_result"]=dict(osmolality_mosm_kg=osm,osmolality_in_spec=270<=osm<=330,
            predicted_viscosity_cp=visc,viscosity_in_spec=visc<=15,syringe_glide_force_n=round(2.2+visc*.68,1),
            net_charge_at_form_ph=charge)
    elif path=="cmc/mass-balance":
        assure_role(role,"scientist")
        data=c["mass_balance"]
        limits={k: (0,1) if k.startswith("yield_") else (0,100) if k=="overfill_pct" else (0.000001,1e8) for k in data}
        update_numeric(data,body,limits)
        c["mass_balance_result"]=mass_balance(data)
        c["tech_transfer_frozen"]=False
    elif seg[:2]==["cmc","qbd"]:
        assure_role(role,"scientist")
        row=find(c["qbd_rows"],"id",seg[2])
        a,b,lo,hi=(num(body,k) for k in ("nor_min","nor_max","par_min","par_max"))
        require(lo<=a<b<=hi,"NOR must be contained within PAR")
        row.update(nor_min=a,nor_max=b,par_min=lo,par_max=hi)
        c["tech_transfer_frozen"]=False
    elif seg[:2]==["cmc","methods"]:
        assure_role(role,"scientist","qc")
        row=find(c["method_qualifications"],"method_id",seg[2])
        update_numeric(row,body,{"linearity_r2":(0,1),"recovery_pct":(0,1000),"repeatability_rsd_pct":(0,100)})
        row["qualified"]=bool(row["specificity_pass"] and row["linearity_r2"]>=.99 and 90<=row["recovery_pct"]<=110
                              and row["repeatability_rsd_pct"]<=row["max_rsd_limit"])
        c["tech_transfer_frozen"]=False
    elif path=="cmc/tech-transfer":
        assure_role(role,"scientist")
        require(p["discovery"]["sequence_lock_hash"] and c["qbd_rows"] and c["method_qualifications"],"Incomplete transfer dossier",409)
        require(all(r["par_min"]<=r["nor_min"]<r["nor_max"]<=r["par_max"] for r in c["qbd_rows"])
                and all(r["qualified"] for r in c["method_qualifications"]),"QC method or control range has not qualified",409)
        c.update(tech_transfer_frozen=True,frozen_by=actor,frozen_at=datetime.now(timezone.utc).isoformat())
    elif path=="cmc/biovia-recipe/site":
        assure_role(role,"qa","production","scientist")
        sites={"WuXi-SuiteA-200L":(200,30,30),"WuXi-SuiteB-2000L":(2000,80,80),"EU-Dublin-2000L":(2000,45,80)}
        site=field(body,"site_id")
        require(site in sites,"Unknown site")
        scale,col,need=sites[site]
        c["biovia_recipe"].update(site_id=site,site_scale_l=scale,site_column_cm=col,required_column_cm=need,
                                  lifecycle_status="Draft",download_verified=False,recipe_sha256="",approved_by=None,approved_at=None)
        c["mass_balance"]["scale_l"]=scale
        c["mass_balance_result"]=mass_balance(c["mass_balance"])
        c["tech_transfer_frozen"]=False
        require(col>=need,"Site equipment does not match recipe requirements",409,p)
    elif seg[:2]==["manufacturing","bom"]:
        assure_role(role,"production")
        row=find(m["bom_materials"],"item_id",seg[2])
        if "actual_kg" in body:
            row["actual_kg"]=num(body,"actual_kg",0,1e8)
        if "qa_status" in body:
            require(body["qa_status"] in ("Released","Quarantined","Expired"),"Invalid material status")
            row["qa_status"]=body["qa_status"]
        require(type(body.get("verify",False)) is bool and bool(set(body)&{"verify","qa_status","actual_kg"}),"Missing material update")
        row.update(dispensed_verified=False,verifier_name=None)
        if body.get("verify"):
            require(row["qa_status"]=="Released" and row["target_kg"]>0 and row["target_kg"]*.99<=row["actual_kg"]<=row["target_kg"]*1.01,
                    "Material is not released or weighing is outside tolerance",409,p)
            verifier=field(body,"verifier_name")
            require(verifier.casefold()!=actor.casefold(),"Independent verifier required",409)
            row.update(dispensed_verified=True,verifier_name=verifier)
    elif seg[:2]==["manufacturing","steps"]:
        assure_role(role,"production")
        check_training(p,actor)
        step=find(m["steps"],"step_id",seg[2])
        verifier=field(body,"verifier_name")
        require(verifier.casefold()!=actor.casefold(),"Independent verifier required",409)
        # An expired known verifier must not be named as a current co-signatory.
        if any(x["actor_name"].casefold()==verifier.casefold() for x in p["qa"]["lms_training"]):
            check_training(p,verifier)
        field(body,"rationale")
        recipe=c["biovia_recipe"]
        require(c["tech_transfer_frozen"] and recipe["download_verified"] and all(
            not ph["manual_override_detected"] and abs(ph["dcs_readback_value"]-ph["setpoint"])<=.001 for ph in recipe["phases"]),
            "Unverified recipe or transfer",409)
        require(all(r["current_cycles"]<r["max_validated_cycles"] for r in m["resin_cycles"]) and
                all(r["elapsed_hours"]<=r["validated_limit_hours"] for r in m["hold_times"]),"Lifetime or hold-time interlock",409)
        eq=find(m["equipment"],"equipment_id",step["equipment_id"])
        require(eq["calibration_valid"] and eq["cip_sip_state"]=="Clean_Ready","Equipment unavailable",409)
        require(all(r["qa_status"]=="Released" and r["target_kg"]*.99<=r["actual_kg"]<=r["target_kg"]*1.01 for r in m["bom_materials"]),
                "Material interlock",409)
        kind=step["step_kind"]
        if kind=="elution_ph":
            step["numeric_reading"]=num(body,"numeric_reading",0,14)
        elif kind=="low_ph_vi":
            step.update(vi_ph=num(body,"vi_ph",0,14),vi_hold_minutes=num(body,"vi_hold_minutes",0,1e5))
        elif kind=="ufdf_fill":
            step["filter_bubble_point_mbar"]=num(body,"filter_bubble_point_mbar",0,1e6)
            if "a280_reading" in body or "dilution_factor" in body:
                a,d=num(body,"a280_reading",0),num(body,"dilution_factor",.00001)
                e=p["discovery"]["locked_e01_percent"]
                step.update(a280_reading=a,dilution_factor=d,computed_conc_mg_ml=a280_concentration(a,d,e))
        step.update(operator_name=actor,verifier_name=verifier)
        step["ipc_verified"]=ipc_accepted(step)
        if not step["ipc_verified"]:
            step.update(status="exception_hold",zone_flag="oos_breach")
            raise QualityError(409,"Recorded measurement failed the approved limit",p)
        require(kind!="elution_ph" or step["status"]!="exception_hold" or p["validation"]["validation_approved"],
                "Validation approval is required to clear this exception",409)
        step.update(status="completed",zone_flag="alert_par" if kind=="elution_ph" and not step["nor_min"]<=step["numeric_reading"]<=step["nor_max"] else "normal")
    elif path=="manufacturing/yield-reconciliation":
        assure_role(role,"qa","production")
        keys=("good_vials","qc_sample_vials","rejected_vials")
        m["yield_reconciliation"]={k:num(body,k,0,1e12,True) for k in keys}
    elif path=="manufacturing/control-recipe/readback":
        assure_role(role,"qa","production","validation")
        recipe=c["biovia_recipe"]
        phase=find(recipe["phases"],"phase_id",field(body,"phase_id"))
        mode=field(body,"mode")
        require(mode in ("inject_override","verify_readback"),"Invalid readback mode")
        observed=num(body,"dcs_readback_value") if "dcs_readback_value" in body else phase["setpoint"]+(.18 if mode=="inject_override" else 0)
        phase.update(dcs_readback_value=observed,manual_override_detected=abs(observed-phase["setpoint"])>.001)
        recipe["download_verified"]=all(not x["manual_override_detected"] and abs(x["dcs_readback_value"]-x["setpoint"])<=.001 for x in recipe["phases"])
        require(recipe["download_verified"],"Control recipe deviation recorded",409,p)
    elif path=="manufacturing/interlocks":
        assure_role(role,"production","qa")
        kind=field(body,"kind")
        if kind=="resin":
            row=find(m["resin_cycles"],"id",field(body,"id"))
            val=num(body,"current_cycles",0,1e8,True)
            row.update(current_cycles=val,status="exhausted" if val>=row["max_validated_cycles"] else "warning" if val>=.9*row["max_validated_cycles"] else "normal")
            require(val<row["max_validated_cycles"],"Cycle limit reached",409,p)
        elif kind=="hold":
            row=find(m["hold_times"],"id",field(body,"id"))
            val=num(body,"elapsed_hours",0,1e6)
            valid=val<=row["validated_limit_hours"]
            row.update(elapsed_hours=val,status="within_limit" if valid else "breached")
            require(valid,"Hold-time exceeded",409,p)
        elif kind=="equipment":
            row=find(m["equipment"],"equipment_id",field(body,"id"))
            state=field(body,"cip_sip_state")
            require(state in ("Clean_Ready","CHT_Expired","Dirty_Pending_CIP"),"Unknown equipment state")
            row.update(cip_sip_state=state,clean_hold_status="Valid" if state=="Clean_Ready" else "Expired")
            require(state=="Clean_Ready","Equipment held",409,p)
        elif kind=="cold_chain":
            row=m["cold_chain"]
            update_numeric(row,{k:v for k,v in body.items() if k!="kind"},
                           {"normal_temp_c":(-100,120),"excursion_temp_c":(-100,120),"normal_hours":(0,1e6),
                            "excursion_hours":(0,1e6),"upper_mkt_limit_c":(-100,120)})
            require(row["normal_hours"]+row["excursion_hours"]>0,"Positive duration required")
            m["cold_chain_result"]=cold_chain(row)
            require(m["cold_chain_result"]["within_budget"],"Cold-chain excursion recorded",409,p)
        else:
            raise QualityError(422,"Unknown interlock type")
    elif seg[:2]==["qc","assays"]:
        assure_role(role,"qc")
        row=find(q["assays"],"assay_id",seg[2])
        rs=num(body,"resolution_rs",0,1000)
        passed=rs>=1.8
        row["sst"].update(resolution_rs=rs,sst_passed=passed,summary=f"Rs={rs:g}")
        if not passed:
            row["status"]="invalid_sst"
        elif row["status"]=="invalid_sst":
            row["status"]="oos" if row.get("linked_oos_id") else "pending"
    elif path=="qc/golden-batch-review":
        assure_role(role,"qc","qa")
        observations = {key: num(body, key) for key, *_ in GOLDEN_BATCH}
        q["golden_batch_review"] = dict(record_id=field(body, "record_id"), observations=observations,
                                        reference="workbench_fixture", drivers=golden_batch_review(observations))
    elif path=="qc/trend":
        assure_role(role,"qc")
        lot=field(body,"lot_id")
        require(not any(r["lot_id"]==lot for r in q["historical_hmw_lots"]),"Duplicate lot ID",409)
        q["historical_hmw_lots"].append({"lot_id":lot,"value":num(body,"value",0,100)})
        q["control_chart"]=control_chart(q["historical_hmw_lots"],2)
        pts=[dict(month=r["month"],value=r["hmw_pct"]) for r in q["stability_points"] if r.get("hmw_pct") is not None]
        q["stability_regression"]=stability(pts,2)
    elif path=="validation/cleaning-maco":
        assure_role(role,"qa","validation")
        row=p["validation"]["cleaning_maco"]
        limits={k:(0.000001,1e15) for k,v in row.items() if isinstance(v,(int,float))}
        limits.update(observed_swab_ug=(0,1e12),recovery_pct=(0.000001,100))
        update_numeric(row,body,limits)
        result=cleaning_maco(row)
        p["validation"]["cleaning_maco_result"]=result
        require(result["observed_pass"],"Cleaning residue exceeded limit",409,p)
    else:
        raise QualityError(501,"This action is unavailable in connected mode")
    invalidate_atr(p)
    return p

