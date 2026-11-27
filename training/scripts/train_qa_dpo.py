"""Run or verify the recorded QA experiment without rewriting a completed benchmark."""
import hashlib
import json
from qa_cases import compact, make_cases
from qa_experiment import CHECKPOINT, OUTPUT, ROOT, digest, main, write_json


def verify_archived():
    report=json.loads(OUTPUT.read_text(encoding="utf-8"))
    cases=make_cases()
    schedule=hashlib.sha256(compact(cases).encode()).hexdigest()
    code=digest(ROOT/"scripts/pilot_source/qa_experiment.py")
    if report["code_sha256"]!=code or report["case_manifest_sha256"]!=schedule:
        raise ValueError("Existing benchmark used a different protocol; keep it in a separate run directory")
    work=ROOT/report["run_directory"]
    if json.loads((work/"heldout_cases.json").read_text(encoding="utf-8"))!=cases["test"]:
        raise ValueError("Held-out cases differ from the archived evidence")
    for stage in ("base","sft","sft_plus_dpo"):
        if digest(work/(stage+"_predictions.jsonl"))!=report["metrics"][stage]["raw_outputs_sha256"]:
            raise ValueError("Archived model outputs differ from the benchmark")
    for name in ("qa_sft","qa_dpo"):
        folder=CHECKPOINT/name
        marker=json.loads((folder/"run_metadata.json").read_text())
        if marker["schedule"]!=schedule or marker["code"]!=code or marker["adapter_sha256"]!=digest(folder/"adapter_model.safetensors"):
            raise ValueError("Adapter provenance mismatch")
    print("Existing benchmark verified; original elapsed times and memory measurements retained.")


def run():
    if OUTPUT.exists():
        verify_archived()
    else:
        resumed=any((CHECKPOINT/name/"run_metadata.json").exists() for name in ("qa_sft","qa_dpo"))
        main()
        if resumed:
            result=json.loads(OUTPUT.read_text())
            result["timing_scope"]="This invocation resumed saved stages. Per-stage training times are from their original runs."
            write_json(OUTPUT,result)


if __name__=="__main__":
    run()
