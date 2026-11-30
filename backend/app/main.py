import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .auth import actor_info, sponsor_directory
from .db import ConflictError, RELEASE_ACTION, Store
from .programs import new_program, seeds, sponsor_view, summarize
from .schemas import FixedReferenceRequest, ModalityDistributionRequest, NewProgram
from .services import data_ingestion, quality, records, recipe_search
from .services.gemini_copilot import ask_copilot, get_gemini_model, is_gemini_configured
from .services.gpu_bio_models import fixed_inference, latest_reference, reference_check
from .services.impact_analysis import build_impact_assessment
from .services.model_gateway import (
    get_gateway_catalog, parse_wetlab_csv, run_gateway_campaign,
    sample_wetlab_seed_rows, summarize_wetlab_records,
)
from .services.reference_identity import catalog_comparison
from .services.reference_distributions import reference_distributions
from .services.regulatory_terms import get_regulatory_dictionary
from .services.scientific_agent import execute_scientific_agent_workflow

PREFIX="/api/v3"
BASE="/programs/{program_id}/"
# Every published operation is registered individually, including explicit unavailable capabilities.
RECORD_ROUTES={
    "PATCH": ("cmc/mass-balance","cmc/formulation","cmc/qbd/{row_id}","cmc/methods/{method_id}","cmc/biovia-recipe/site",
              "manufacturing/bom/{item_id}","manufacturing/yield-reconciliation","manufacturing/interlocks",
              "qc/assays/{assay_id}/sst","validation/cleaning-maco"),
    "POST": ("discovery/lock","cmc/tech-transfer","manufacturing/steps/{step_id}","manufacturing/control-recipe/readback","qc/trend","qc/golden-batch-review"),
}
QUALITY_ROUTES={
    "POST": ("cmc/biovia-recipe/approve","qc/oos/{oos_id}/advance","qc/assays/{assay_id}/disposition","qc/empower-audit",
             "qa/capa/{deviation_id}/effectiveness","qa/capa/{deviation_id}/close","qa/release","qa/post-release-events",
             "qa/post-release-events/{event_id}/resolve","qa/atr-sign","validation/resolve-drift/{drift_id}",
             "qa/change-controls/{cc_id}/qta","validation/probes","validation/run-sandbox","validation/approve","sponsor-portal/sign"),
    "PATCH": ("qa/lms-training","qc/sterility-retention","validation/ppq/{metric_id}","validation/interface-iqoq"),
}
UNAVAILABLE={"POST":("discovery/ai-screen","discovery/mutate")}
DEFAULT_DB="sqlite:///"+str((Path(__file__).resolve().parents[1]/"bioveritas.db").as_posix())


def envelope(status, message, **extra):
    return JSONResponse(status_code=status,content=dict(ok=status<400,status=status,message=message,
                        blockers=[message] if status>=400 else [],**extra))


def create_app(database_url=None, *, guided_demo=False):
    demo_url="sqlite:///:memory:"
    store=Store(demo_url if guided_demo else database_url or os.environ.get("DATABASE_URL",DEFAULT_DB))
    active_requests=0
    @asynccontextmanager
    async def lifespan(application):
        store.initialize(seeds())
        yield
        store.engine.dispose()

    app=FastAPI(title="BioVeritas — AI EBR & Manufacturing Intelligence",version="3.0.0",lifespan=lifespan)
    app.state.store=store
    app.state.sponsors=sponsor_directory()

    @app.middleware("http")
    async def isolate_sponsor(request,call_next):
        if request.headers.get("X-Actor-Role")=="sponsor" and request.method!="OPTIONS":
            path=request.url.path.rstrip("/")
            allowed=(path==PREFIX+"/health" or path==PREFIX+"/regulatory-terms" or path==PREFIX+"/sponsor-portal" or
                     (path.startswith(PREFIX+"/programs/") and path[len(PREFIX+"/programs/"):].split("/")[1:] in
                      (["sponsor-portal"],["sponsor-portal","sign"],["copilot","ask"])))
            if not allowed:
                return envelope(403,"Sponsor access denied")
        return await call_next(request)

    if guided_demo:
        reset_path=PREFIX+"/guided-demo/reset"

        @app.middleware("http")
        async def track_demo_requests(request,call_next):
            nonlocal active_requests
            if request.url.path.rstrip("/")==reset_path:
                return await call_next(request)
            active_requests+=1
            try:
                return await call_next(request)
            finally:
                active_requests-=1

        @app.post(reset_path)
        async def reset_guided_demo(identity=Depends(actor_info)):
            nonlocal store
            if identity[0]!="qa":
                return envelope(403,"Guided Demo reset requires QA role")
            if active_requests:
                return envelope(409,"Wait for current demo operations to finish and retry")
            replacement=Store(demo_url)
            try:
                replacement.initialize(seeds())
            except Exception:
                replacement.engine.dispose()
                raise
            previous=store
            store=replacement
            app.state.store=replacement
            previous.engine.dispose()
            return envelope(200,"Guided Demo restored from synthetic fixtures")

    origins=["http://127.0.0.1:5174","http://localhost:5174"]
    if os.getenv("BIO_FRONTEND_ORIGIN"):
        origins.append(os.environ["BIO_FRONTEND_ORIGIN"])
    app.add_middleware(CORSMiddleware,allow_origins=origins,
                       allow_methods=["GET","POST","PATCH"],
                       allow_headers=["Content-Type","X-Actor-Role","X-Actor-Name","If-Match","Idempotency-Key"])

    @app.exception_handler(ConflictError)
    async def conflict(request,exc):
        return envelope(409,str(exc),detail=str(exc))

    def get(pid):
        try:
            return store.get(pid)
        except KeyError:
            raise HTTPException(404,"Unknown program")

    def check_owner(p,role,actor):
        if role=="sponsor" and p["sponsor_name"]!=app.state.sponsors.get(actor.casefold()):
            raise HTTPException(403,"Sponsor access denied")

    def visible_program(program_id, identity):
        try:
            p=store.get(program_id)
        except KeyError:
            if identity[0]=="sponsor":
                raise HTTPException(403,"Sponsor access denied")
            raise HTTPException(404,"Unknown program")
        check_owner(p,*identity)
        return p

    @app.get(PREFIX+"/health")
    def health():
        with store.engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return dict(status="ok",database=store.dialect,api_version="3.0.0",configured_ai_mode=os.getenv("BIO_AI_MODE","proxy"),
                    model_backend="deterministic_proxy",iptm_is_real_folding=False,
                    guided_demo=guided_demo,gemini_configured=not guided_demo and is_gemini_configured(),gemini_model=get_gemini_model())

    @app.get(PREFIX+"/programs")
    def listing(identity=Depends(actor_info)):
        return store.list_programs()

    @app.post(PREFIX+"/programs",status_code=201)
    def create(body:NewProgram,identity=Depends(actor_info)):
        role,actor=identity
        if role not in ("qa","scientist"):
            raise HTTPException(403,"Only quality or science staff can register programs")
        return envelope(201,"Program created",program=store.create(new_program(body),actor,role))

    @app.get(PREFIX+"/programs/{program_id}")
    def dossier(program_id:str,identity=Depends(actor_info)):
        return get(program_id)

    @app.get(PREFIX+"/programs/{program_id}/audit-bundle")
    def bundle(program_id:str,identity=Depends(actor_info)):
        try:
            p=store.verified_document(program_id)
        except KeyError:
            raise HTTPException(404,"Unknown program")
        return dict(program=p,events=p["audit_trail"],chain_verified=True,version=p["version"],
                    state_fingerprint=p["state_fingerprint"])

    @app.get(PREFIX+"/programs/{program_id}/release-gates")
    def release_gates(program_id:str,identity=Depends(actor_info)):
        return quality.gates(get(program_id))

    @app.post(PREFIX+"/demo/reset-all")
    def reset_local_sandbox(identity=Depends(actor_info)):
        nonlocal store
        if identity[0] == "sponsor":
            raise HTTPException(403, "Sponsor access denied")
        url_str = str(store.engine.url)
        if not url_str.startswith("sqlite"):
            raise HTTPException(409, "Reset is only available for local SQLite workspace")
        db_file = store.engine.url.database
        store.engine.dispose()
        if db_file and db_file != ":memory:":
            p_file = Path(db_file)
            if p_file.exists():
                p_file.unlink()
        replacement = Store(url_str)
        replacement.initialize(seeds())
        store = replacement
        app.state.store = replacement
        return envelope(200, "已重置 WX-409、WX-712、WX-208 至初始干净状态", programs=store.list_programs())

    @app.post(PREFIX+"/programs/{program_id}/ingest/records")
    def ingest_records(program_id:str,body:dict=Body(...),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        p=get(program_id)
        source_system=str(body.get("source_system","")).strip()
        csv_text=body.get("csv_text")
        rows=body.get("rows")
        try:
            parsed_rows=data_ingestion.parse_csv_rows(csv_text) if isinstance(csv_text,str) and csv_text.strip() else rows
            if not isinstance(parsed_rows,list) or not parsed_rows:
                raise ValueError("请提供 csv_text 或非空的 rows 数组")
            updated,summary=data_ingestion.ingest_external_records(p,source_system,parsed_rows,actor)
        except ValueError as exc:
            raise HTTPException(422,str(exc)) from exc
        action=f"INGEST_{summary['source_system'].upper()}"
        reason=(
            f"接入 {summary['source_system']} 数据 {summary['records_processed']} 条"
            + (f"（自动识别异常 {len(summary['anomalies_detected'])} 项）" if summary["anomalies_detected"] else "（全部在控）")
        )
        saved=store.save(summarize(updated),p["version"],actor,role,action,reason,"manufacturing",coa=None)
        return envelope(200,reason,program=saved,ingestion_summary=summary)

    @app.get(PREFIX+"/programs/{program_id}/reference-identity/{variant_id}")
    def reference_identity(program_id:str, variant_id:str, identity=Depends(actor_info)):
        p=get(program_id)
        record=next((r for r in p["discovery"]["variants"] if r["variant_id"]==variant_id),None)
        if record is None:
            raise HTTPException(404,"Reference specimen not found")
        return catalog_comparison(record)

    @app.post(PREFIX+BASE+"discovery/fto-codon", summary="Read fixed modality reference distributions",
              responses={200: {"description": "Numerical TC-19 pairing and DAR reference distributions"},
                         501: {"description": "Combined discovery calculation unavailable"}})
    def modality_report(program_id: str, body: ModalityDistributionRequest | None = None,
                        identity=Depends(actor_info)):
        if identity[0] != "scientist":
            raise HTTPException(403, "Scientist role required")
        get(program_id)
        if body is None or body.operation is None:
            return envelope(501, "The combined discovery calculation is unavailable")
        return envelope(200, "Reference distributions calculated", modality_distribution=reference_distributions())

    @app.get(PREFIX+"/sponsor-portal")
    def sponsor_listing(identity=Depends(actor_info)):
        role,actor=identity
        if role!="sponsor":
            raise HTTPException(403,"Sponsor account required")
        return [sponsor_view(p) for p in store.list_programs() if p["sponsor_name"]==app.state.sponsors[actor.casefold()]]

    @app.get(PREFIX+"/programs/{program_id}/sponsor-portal")
    def portal(program_id:str,identity=Depends(actor_info)):
        return sponsor_view(visible_program(program_id,identity))

    @app.post(PREFIX+"/models/reference-check")
    def gpu_check(identity=Depends(actor_info)):
        return reference_check()

    @app.post(PREFIX+"/models/reference-inference",responses={
        403:{"description":"Actor access denied"},409:{"description":"GPU reference check already running"},
        503:{"description":"GPU runtime unavailable or inference failed"}})
    def gpu_reference(request:FixedReferenceRequest=Body(default_factory=FixedReferenceRequest),
                      identity=Depends(actor_info)):
        status,result=fixed_inference()
        return JSONResponse(status_code=status,content=result)

    @app.get(PREFIX+"/models/reference-inference")
    def last_gpu_reference(identity=Depends(actor_info)):
        return latest_reference()

    @app.get(PREFIX+"/regulatory-terms")
    def regulatory_terms(identity=Depends(actor_info)):
        return get_regulatory_dictionary()

    @app.get(PREFIX+"/model-gateway/catalog")
    def model_gateway_catalog(identity=Depends(actor_info)):
        if identity[0]=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        return get_gateway_catalog()

    @app.get(PREFIX+"/programs/{program_id}/discovery/campaigns")
    def list_campaigns(program_id:str,identity=Depends(actor_info)):
        if identity[0]=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        get(program_id)
        return dict(ok=True,items=store.list_discovery_campaigns(program_id))

    @app.post(PREFIX+"/programs/{program_id}/discovery/campaigns",status_code=201)
    def create_campaign(program_id:str,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        p=get(program_id)
        wl=store.list_wetlab_records(program_id)
        cfg=body.get("config") if isinstance(body.get("config"),dict) else body
        wts=body.get("weights") if isinstance(body.get("weights"),dict) else None
        result=run_gateway_campaign(p,config=cfg,weights=wts,wetlab_records=wl)
        db_row={
            "campaign_id":result["campaign_id"],
            "program_id":program_id,
            "round_num":result["round_num"],
            "engine_id":result["engine_id"],
            "dossier_version":result["dossier_version"],
            "config_json":result["config"],
            "result_json":result,
            "created_by":actor,
            "created_role":role,
            "created_at":result["created_at"],
        }
        saved=store.save_discovery_campaign(db_row)
        return envelope(201,"Rule-driven discovery campaign persisted via Scientific Model Gateway",campaign=saved)

    @app.get(PREFIX+"/programs/{program_id}/discovery/wetlab-records")
    def get_wetlab_records(program_id:str,identity=Depends(actor_info)):
        if identity[0]=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        get(program_id)
        rows=store.list_wetlab_records(program_id)
        return dict(ok=True,items=rows,summary=summarize_wetlab_records(rows))

    @app.post(PREFIX+"/programs/{program_id}/discovery/wetlab-records",status_code=201)
    def post_wetlab_records(program_id:str,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        if role not in ("scientist","qc","qa"):
            raise HTTPException(403,"Only Scientist, QC, or QA staff can ingest wet-lab records")
        get(program_id)
        if body.get("load_sample_batch") is True:
            items=sample_wetlab_seed_rows(program_id)
            rationale="加载预置模拟湿实验样本（仅用于演示 DBTL 惩罚机制，非真实 LIMS 实测）"
        elif isinstance(body.get("csv_text"),str):
            try:
                items=parse_wetlab_csv(body["csv_text"],program_id)
            except ValueError as exc:
                raise HTTPException(422,str(exc)) from exc
            rationale="导入真实上传 LIMS 湿实验 CSV 数据并持久化落库"
        else:
            cid=str(body.get("candidate_id","")).strip()
            outcome=str(body.get("outcome","")).strip().lower()
            if not cid or outcome not in ("pass","fail"):
                raise HTTPException(422,"Provide csv_text, load_sample_batch=true, or candidate_id + valid outcome")
            try:
                kd=float(body.get("spr_kd_nm",0.65))
                titer=float(body.get("cho_titer_g_l",4.5))
                sec=float(body.get("sec_monomer_pct",97.5))
                ic50=float(body.get("cell_ic50_nm",round(kd*1.85,2)))
                rnum=max(1,int(body.get("round_num",1)))
            except (TypeError,ValueError) as exc:
                raise HTTPException(422,f"Invalid numeric field: {exc}") from exc
            if not (kd>0 and titer>=0 and 0<=sec<=100):
                raise HTTPException(422,"Numeric wet-lab readings out of physical range")
            raw_toks=body.get("mutation_tokens")
            if isinstance(raw_toks,list):
                toks=[str(t).strip() for t in raw_toks if str(t).strip()]
            elif isinstance(raw_toks,str):
                toks=[t.strip() for t in re.split(r"[;|,\s]+",raw_toks) if t.strip()]
            else:
                toks=["WT"]
            from uuid import uuid4
            items=[{
                "record_id":f"WL-{program_id}-{uuid4().hex[:6].upper()}",
                "program_id":program_id,
                "candidate_id":cid,
                "round_num":rnum,
                "mutation_tokens":toks or ["WT"],
                "spr_kd_nm":round(kd,3),
                "cho_titer_g_l":round(titer,2),
                "cell_ic50_nm":round(ic50,2),
                "sec_monomer_pct":round(sec,2),
                "outcome":outcome,
                "source_kind":"manual_entry",
                "fail_note":str(body.get("fail_note") or "").strip() or (f"手工录入异常（SEC {sec:.1f}% / Titer {titer:.2f} g/L）" if outcome=="fail" else None),
            }]
            rationale=f"手工录入候选 {cid} 湿实验实测记录并持久化落库"
        all_rows,added_count,updated_prog=store.ingest_wetlab_records(program_id,items,actor,role,rationale,summarize)
        return envelope(201,f"Persisted {added_count} wet-lab record(s)",
                        items=all_rows,inserted_count=added_count,summary=summarize_wetlab_records(all_rows),
                        program=updated_prog)

    @app.get(PREFIX+"/programs/{program_id}/scientific-agent/runs")
    def list_scientific_runs(program_id:str,identity=Depends(actor_info)):
        if identity[0]=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        get(program_id)
        return dict(ok=True,items=store.list_scientific_agent_runs(program_id))

    @app.post(PREFIX+"/programs/{program_id}/scientific-agent/run",status_code=201)
    def run_scientific_agent(program_id:str,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        p=get(program_id)
        all_progs=store.list_programs()
        wl=store.list_wetlab_records(program_id)
        prior_camps=store.list_discovery_campaigns(program_id)
        goal=str(body.get("goal","")).strip()
        create_impact=bool(body.get("create_impact_draft",True))
        run_row,camp_row,impact_row=execute_scientific_agent_workflow(
            p,all_progs,wl,prior_camps,actor,role,goal,create_impact_draft=create_impact
        )
        saved_run,saved_camp,saved_assessment=store.save_scientific_agent_run(run_row,camp_row,impact_row)
        return envelope(201,"5-step Scientific Agent Workflow executed and persisted",
                        run=saved_run,campaign=saved_camp,assessment=saved_assessment)

    @app.post(PREFIX+"/programs/{program_id}/recipe-search")
    def match_recipe(program_id:str,body:dict=Body(...),identity=Depends(actor_info)):
        p=visible_program(program_id,identity)
        query=body.get("query")
        if not isinstance(query,str) or not 1 <= len(query.strip()) <= 4000:
            raise HTTPException(422,"请输入 1 至 4000 字的任务描述")
        try:
            return recipe_search.search_recipe(p,query.strip())
        except recipe_search.SearchUnavailable as exc:
            raise HTTPException(503,str(exc)) from exc

    @app.get(PREFIX+"/programs/{program_id}/impact-analyses")
    def list_impact_analyses(program_id:str,identity=Depends(actor_info)):
        if identity[0]=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        get(program_id)
        return dict(ok=True,items=store.list_impact_assessments(program_id))

    @app.post(PREFIX+"/programs/{program_id}/impact-analyses",status_code=201)
    def create_impact_analysis(program_id:str,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        p=get(program_id)
        structured = "phase_code" in body or "target_value" in body
        if structured:
            question=str(body.get("query",""))[:4000]
            if body.get("expected_version") != p["version"]:
                raise HTTPException(409,"卷宗已更新，请重新确认配方")
            phase=next((x for x in p["cmc"]["biovia_recipe"]["phases"] if x["phase_code"]==body.get("phase_code")),None)
            if not phase:
                raise HTTPException(422,"未在当前受控配方中找到指定步骤")
            value=str(body.get("target_value","")).strip()
            if not value or len(value)>40:
                raise HTTPException(422,"请输入有效的拟议目标值")
            is_ph = "PH" in (phase.get("param_name","") + " " + phase.get("unit","")).upper()
            if is_ph:
                if not re.fullmatch(r"[0-9]{1,2}(?:\.[0-9]{1,16})?",value) or not 0<=float(value)<=14 or float(value)==phase["setpoint"]:
                    raise HTTPException(422,"请输入有效且不同于当前设定的 pH 数值 (0–14)")
                change_type="elution_ph_window"
                change_from=f'pH {phase["setpoint"]}（受控 Recipe）'
                change_to=f"pH {value}"
            else:
                try:
                    num=float(value)
                except ValueError:
                    raise HTTPException(422,"请输入有效的数值目标")
                if num==float(phase["setpoint"]):
                    raise HTTPException(422,"拟议目标值需不同于当前设定值")
                unit=phase.get("unit","")
                change_type="recipe_param_change"
                change_from=f'{phase["setpoint"]} {unit}（受控 Recipe）'.strip()
                change_to=f'{value} {unit}'.strip()
            body=dict(change_type=change_type,change_title=f'{phase["phase_code"]} · {phase["param_name"]}变更',
                      change_from=change_from,change_to=change_to)
        all_progs=store.list_programs()
        record=build_impact_assessment(p,all_progs,actor,role,change_spec=body if isinstance(body,dict) else None)
        if structured:
            payload=record["payload_json"]
            payload["review_flow"]={"items":{}, "submitted_by":None}
            try:
                payload["semantic_evidence"]={"model":recipe_search.MODEL,
                    "matches":recipe_search.evidence_matches(p,question,phase)}
            except recipe_search.SearchUnavailable:
                payload["semantic_evidence"]={"model":None,"matches":[]}
        saved=store.create_impact_assessment(record)
        return envelope(201,"Cross-stage impact assessment generated",assessment=saved)

    @app.post(PREFIX+"/programs/{program_id}/impact-analyses/{assessment_id}/review")
    def review_impact(program_id:str,assessment_id:str,body:dict=Body(...),identity=Depends(actor_info)):
        role,actor=identity
        if role not in ("scientist","qa"):
            raise HTTPException(403,"仅 CMC 或 QA 可复核")
        action=body.get("action")
        key=body.get("dimension")
        if action == "handoff":
            if role != "scientist":
                raise HTTPException(403,"只有提出变更的 CMC 可确认这份交接单")
            if not isinstance(body.get("actions"), dict) or not isinstance(body.get("expected_items"), dict):
                raise HTTPException(422,"请核对完整交接单")
        elif action not in ("include","follow_up","exclude","submit") or (action!="submit" and not isinstance(key,str)):
            raise HTTPException(422,"请选择有效的复核操作")
        reason=body.get("reason","")
        if not isinstance(reason,str) or len(reason)>1000 or (action=="exclude" and not reason.strip()):
            raise HTTPException(422,"排除验证项目需要填写理由，最多 1000 字")
        try:
            result=store.review_impact(program_id,assessment_id,actor,role,action,key,reason.strip(),
                                       body.get("actions"),body.get("expected_items"))
        except PermissionError as exc:
            raise HTTPException(403,str(exc))
        except KeyError:
            raise HTTPException(404,"找不到评估或复核项")
        return {"assessment":result}

    @app.post(PREFIX+"/programs/{program_id}/impact-analyses/{assessment_id}/decision")
    def decide_impact_analysis(program_id:str,assessment_id:str,request:Request,
                               body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        if role=="sponsor":
            raise HTTPException(403,"Sponsor access denied")
        decision=str(body.get("decision","")).strip().lower()
        if decision not in ("approve","reject"):
            raise HTTPException(422,"decision must be 'approve' or 'reject'")
        if decision=="approve" and role!="qa":
            raise HTTPException(403,"Formal change control initiation requires QA authority")
        if decision=="reject" and role not in ("qa","scientist"):
            raise HTTPException(403,"Only QA or R&D/CMC Scientist staff can reject an impact assessment draft")
        rationale=str(body.get("rationale","")).strip()
        if not rationale or len(rationale)>2000:
            raise HTTPException(422,"Rationale is required and must be <= 2000 characters")
        idem_key=(request.headers.get("Idempotency-Key") or str(body.get("idempotency_key") or "")).strip()
        if not idem_key or len(idem_key)>128:
            raise HTTPException(422,"Idempotency-Key header or idempotency_key is required")
        expected=body.get("expected_version")
        header=request.headers.get("If-Match")
        if header is not None:
            token=header.strip().strip('"')
            if not token.isdecimal() or (expected is not None and expected!=int(token)):
                raise HTTPException(422,"Invalid or inconsistent version")
            expected=int(token)
        if expected is not None and type(expected) is not int:
            raise HTTPException(422,"Version must be an integer")
        try:
            assessment,updated_prog,replayed=store.decide_impact_assessment(
                program_id,assessment_id,decision,rationale,actor,role,expected,idem_key,summarize
            )
        except KeyError:
            raise HTTPException(404,"Unknown program or impact assessment")
        msg=("Idempotent replay: existing decision returned without duplicate change control"
             if replayed else ("Formal change control initiated and recorded in audit trail"
                               if decision=="approve" else "Impact assessment draft rejected and audited"))
        return envelope(200,msg,assessment=assessment,program=updated_prog,idempotent_replay=replayed)

    @app.post(PREFIX+"/programs/{program_id}/copilot/ask")
    async def copilot_ask(program_id:str,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
        role,actor=identity
        p=visible_program(program_id,identity)
        q=str(body.get("question","")).strip()
        if not q or len(q)>4000:
            raise HTTPException(422,"Question is required and must be <= 4000 characters")
        history=body.get("history") if isinstance(body.get("history"),list) else []
        campaign_summary=body.get("campaign_summary") if isinstance(body.get("campaign_summary"),dict) else None
        assessments=None if role=="sponsor" else store.list_impact_assessments(program_id)[:2]
        sci_runs=None if role=="sponsor" else store.list_scientific_agent_runs(program_id)[:2]
        wl_summary=None if role=="sponsor" else summarize_wetlab_records(store.list_wetlab_records(program_id))
        return await ask_copilot(p,role,actor,q,history=history,campaign_summary=campaign_summary,
                                 impact_assessments=assessments,scientific_runs=sci_runs,wetlab_summary=wl_summary,
                                 allow_external_model=not guided_demo)

    def handler(template,service):
        def run(program_id:str,request:Request,body:dict=Body(default_factory=dict),identity=Depends(actor_info)):
            role,actor=identity
            p=visible_program(program_id,identity)
            if service is None:
                return envelope(501,"This capability is unavailable in the connected service",
                                model_backend="deterministic_proxy",iptm_is_real_folding=False)
            # Optional optimistic precondition; the database always provides a compare-and-swap.
            body=dict(body)
            expected=body.pop("expected_version",None)
            header=request.headers.get("If-Match")
            if header is not None:
                token=header.strip().strip('"')
                if not token.isdecimal() or (expected is not None and expected!=int(token)):
                    raise HTTPException(422,"Invalid or inconsistent version")
                expected=int(token)
            if expected is not None and type(expected) is not int:
                raise HTTPException(422,"Version must be an integer")
            if expected is not None and expected!=p["version"]:
                raise ConflictError("Refresh dossier before retrying")
            path=template.format(**request.path_params)
            action=template.upper().replace("/","_")
            status=200
            message="Change recorded"
            try:
                if service is records and p["qa"].get("lot_status") in ("released","rejected"):
                    raise quality.QualityError(409,"Closed lot requires post-release review")
                updated=service.apply(p,path,body,actor,role)
            except quality.QualityError as exc:
                if exc.program is None:
                    return envelope(exc.status_code,exc.detail,detail=exc.detail)
                updated=exc.program
                quality.invalidate_atr(updated)
                status,message=exc.status_code,exc.detail
                action+="_HOLD"
            cert=None
            if path=="qa/release" and updated["qa"].get("issued_coa")!=p["qa"].get("issued_coa"):
                cert=updated["qa"]["issued_coa"]
                action=RELEASE_ACTION
            stage=path.split("/")[0].replace("-","_")
            reason=body.get("rationale") or body.get("reason") or message
            if not isinstance(reason,str) or len(reason)>4096:
                raise HTTPException(422,"Invalid reason")
            saved=store.save(summarize(updated),p["version"],actor,role,action,reason,stage,coa=cert)
            if role=="sponsor":
                return envelope(status,message,portal=sponsor_view(saved))
            return envelope(status,message,program=saved)
        return run

    for service,routes in ((records,RECORD_ROUTES),(quality,QUALITY_ROUTES),(None,UNAVAILABLE)):
        for method,templates in routes.items():
            for t in templates:
                app.add_api_route(PREFIX+BASE+t,handler(t,service),methods=[method],name=t,
                                  operation_id=method.lower()+"_"+t.replace("/","_").replace("{","").replace("}",""))
    # Preserve the canonical parameter schemas alongside the runtime-only quality endpoints.
    generated=app.openapi()
    contract=json.loads(Path(__file__).with_name("request_schemas.json").read_text(encoding="utf-8"))
    generated["components"]["schemas"].update(contract["schemas"])
    for path,methods in generated["paths"].items():
        for op in methods.values():
            params=op.setdefault("parameters",[])
            known={param["name"] for param in params}
            route_path=path.removeprefix(PREFIX)
            model_name=contract["bodies"].get(route_path)
            if model_name and "requestBody" in op:
                op["requestBody"]={"required":True,"content":{"application/json":{
                    "schema":{"$ref":"#/components/schemas/"+model_name}}}}
            for key in re.findall(r"{(\w+)}",path):
                if key not in known:
                    params.append(dict(name=key,**{"in":"path"},required=True,schema={"type":"string"}))
            if path!=PREFIX+"/health":
                for name in ("X-Actor-Role","X-Actor-Name"):
                    params.append(dict(name=name,**{"in":"header"},required=True,schema={"type":"string"}))
            if path.startswith(PREFIX+BASE):
                for code in ("403","409","422"):
                    op["responses"].setdefault(code,{"description":"Request rejected"})
                if path.removeprefix(PREFIX+BASE) in sum((list(ts) for ts in UNAVAILABLE.values()),[]):
                    op.pop("requestBody",None)
                    op["responses"]={"501":{"description":"Unavailable"},"403":{"description":"Access denied"}}
    return app


app=create_app(guided_demo=os.getenv("BIO_GUIDED_DEMO")=="1")

