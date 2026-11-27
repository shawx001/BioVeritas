from pathlib import Path
import json
from hashlib import sha256
from .services import quality, records
from .services.bio_science_math import mass_balance
from .schemas import SponsorPortal

STAGES = [
    ("discovery","R","Discovery","scientist"), ("cmc","D","CMC","scientist"),
    ("manufacturing","M","Manufacturing","production"), ("qc","QC","Quality Control","qc"),
    ("qa","QA","Quality Assurance","qa"), ("validation","V","Validation","validation"),
]


def summarize(p):
    decisions=quality.gates(p)
    cards=[]
    for stage,code,label,owner in STAGES:
        checks=[x for x in decisions if x["stage_link"]==stage]
        blocked=sum(not x["passed"] for x in checks)
        if stage=="discovery":
            blocked=int(not p["discovery"].get("sequence_lock_hash"))
        if stage=="qa":
            blocked=sum(not x["passed"] for x in decisions)
        state="blocked" if blocked else "passed"
        if stage=="qa" and p["qa"]["lot_status"]=="in_review" and not blocked:
            state="pending_review"
        if stage=="qa" and p["qa"]["lot_status"]=="reopened":
            state="reopened"
        cards.append(dict(stage=stage,code=code,label=label,shortTag=code,ownerRole=owner,
                          status=state,blockerCount=blocked,headline="Review required" if blocked else "Checks complete"))
    p["gates"]=cards
    return p


def seeds():
    rows=json.loads(Path(__file__).with_name("seed_programs.json").read_text(encoding="utf-8"))
    for p in rows:
        p["cmc"]["mass_balance_result"]=mass_balance(p["cmc"]["mass_balance"])
        for s in p["manufacturing"]["steps"]:
            if s["status"]=="completed":
                s["ipc_verified"]=records.ipc_accepted(s)
        cert=p["qa"].get("issued_coa")
        if cert:
            cert["source"]="imported_demo_record"
            cert["source_digest_label"]=cert.pop("sha256_hash")
            cert["sha256_hash"]=sha256(json.dumps(cert,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        summarize(p)
    return rows


def new_program(body):
    # Create an empty dossier of the same shape, without copying any approval or evidence.
    def empty(value):
        if isinstance(value,dict):
            return {k:empty(v) for k,v in value.items()}
        if isinstance(value,list):
            return []
        if isinstance(value,bool):
            return False
        if isinstance(value,(int,float)):
            return 0
        return "" if isinstance(value,str) else None
    p=empty(seeds()[0])
    pid=body.program_code.upper()
    p.update(program_id=pid,program_code=pid,version=1,molecule_name=body.molecule_name,modality=body.modality,
             sponsor_name=body.sponsor_name,target_indication=body.target_indication,priority="P3")
    p["discovery"].update(sequence_lock_hash=None,locked_by=None,locked_at=None)
    p["manufacturing"]["batch_lot_id"]=body.batch_lot_id
    p["qa"].update(lot_status="in_review",latest_release=None,issued_coa=None)
    p["qc"]["coa_status"]="draft"
    p["cmc"]["biovia_recipe"]["lifecycle_status"]="Draft"
    p["validation"]["ppq_assessment"]="pending"
    return summarize(p)


def sponsor_view(p):
    statuses={"in_review":"质量审核中","released":"已放行","rejected":"未放行","reopened":"批后复核中"}
    state=p["qa"]["lot_status"]
    cert=p["qa"].get("issued_coa") if state=="released" and p["qc"]["coa_status"]=="issued" else None
    lot=p["manufacturing"]["batch_lot_id"]
    summary=dict(issued=bool(cert),lot_id=lot,key_specs=[])
    if cert:
        summary.update({k:cert[k] for k in ("coa_no","issued_at","qp_signer","sha256_hash")})
        summary["key_specs"]=[dict(metric=r["test_name"],spec=r["spec"],result=r["result"]) for r in cert["specs"]]
    permitted=("program_id","program_code","version","molecule_name","modality","sponsor_name","target_indication")
    return SponsorPortal(**{k:p[k] for k in permitted},batch_lot_id=lot,overall_status_label=statuses[state],
        sanitized_milestones=[dict(code=g["code"],label=g["label"],status="completed" if g["status"]=="passed" else "in_progress",
                                   note="已完成" if g["status"]=="passed" else "进行中") for g in p["gates"]],
        coa_summary=summary,deliverables=[d for d in p["sponsor_deliverables"] if d["available"]],
        isolation_notice="仅供查阅本申办方的项目里程碑、已发布文件和签收事项。").model_dump(exclude_none=False)

