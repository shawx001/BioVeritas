"""Offline RTX inference on the two unmodified human insulin chains in PDB 3I40."""
import argparse
from datetime import datetime, timezone
import gc
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import threading
import time


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.services.gpu_bio_models import REFERENCE_HASH

# Entity 1/A and 2/B in the checksum-verified experimental record.
CHAINS = ("GIVEQCCTSICSLYQLENYCN", "FVNQHLCGSHLVEALYLVCGERGFFYTPKA")
DIGESTS = {
    "esm/model.safetensors": "a08adabb949fa67ad3c14b509d04fd60368b35007b0095e3358f81200c4f4db0",
    "boltz/boltz1_conf.ckpt": "fea245d912c570ec117b2277c2719f312a6fc109c07b6f6ef741690ee775c2f5",
    "boltz/ccd.pkl": "2d3b2f03a3c5665944adba51e33263511e51b21c9cd05d902f9c4b7c1e58d2f4",
}
LIMIT_BYTES = 13_500_000_000


def verify(path, expected):
    with path.open("rb") as fh:
        if hashlib.file_digest(fh, "sha256").hexdigest() != expected:
            raise ValueError("Unexpected artifact digest for " + path.name)


def esm_reference(torch, weights):
    from transformers import AutoTokenizer, EsmModel

    tokenizer = AutoTokenizer.from_pretrained(weights, local_files_only=True)
    model = EsmModel.from_pretrained(weights, add_pooling_layer=False, torch_dtype=torch.bfloat16,
                                     local_files_only=True).eval().to("cuda")
    inputs = tokenizer(list(CHAINS), return_tensors="pt", padding=True).to("cuda")
    with torch.inference_mode():
        representation = model(**inputs).last_hidden_state
        if not torch.isfinite(representation).all():
            raise ValueError("Non-finite ESM representation")
        # Hash only actual amino acid positions, excluding BOS/EOS and padding.
        values = torch.cat([representation[i, 1:1+len(s)] for i,s in enumerate(CHAINS)])
        fingerprint = hashlib.sha256(values.float().cpu().numpy().tobytes()).hexdigest()
    return dict(model="ESM-2 650M", dtype=str(representation.dtype), residue_count=values.shape[0],
                embedding_dimensions=values.shape[1], embedding_sha256=fingerprint)


def boltz_reference(torch, cache, run):
    from boltz.main import predict
    import yaml

    input_path = run / "insulin_3i40.yaml"
    data = {"version":1, "sequences":[{"protein":{"id":key,"sequence":seq,"msa":"empty"}}
                                      for key,seq in zip(("A","B"),CHAINS)]}
    input_path.write_text(yaml.safe_dump(data,sort_keys=False), encoding="utf-8")
    predict.main(args=[str(input_path), "--out_dir",str(run),"--cache",str(cache),
                       "--checkpoint",str(cache/"boltz1_conf.ckpt"),"--accelerator","gpu",
                       "--devices","1","--num_workers","0","--seed","42",
                       "--recycling_steps","3","--sampling_steps","200","--diffusion_samples","1"],
                 standalone_mode=False)
    scores = list(run.rglob("confidence*model_0.json"))
    structures = list(run.rglob("*model_0.cif"))
    if len(scores)!=1 or len(structures)!=1:
        raise RuntimeError("Fresh prediction artifacts missing")
    conf = json.loads(scores[0].read_text(encoding="utf-8"))
    iptm = float(conf["iptm"])
    if not math.isfinite(iptm) or not 0<=iptm<=1:
        raise RuntimeError("Invalid folding confidence")
    return dict(model="Boltz-1", seed=42, msa="single_sequence", iptm=iptm,
                prediction_dir=str(run), structure_sha256=hashlib.sha256(structures[0].read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["esm","both"], default="both")
    args = parser.parse_args()
    diag = ROOT/".diagnostics"
    weights = diag/"weights"
    verify(diag/"3I40.cif", REFERENCE_HASH)
    for file,digest in DIGESTS.items():
        if args.stage=="both" or file.startswith("esm/"):
            verify(weights/file,digest)
    os.environ["HF_HUB_OFFLINE"]="1"
    import torch
    if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
        raise RuntimeError("CUDA BF16 is unavailable")
    name = torch.cuda.get_device_name(0)
    if "5080" not in name:
        raise RuntimeError("RTX 5080 required")
    capacity = torch.cuda.get_device_properties(0).total_memory
    torch.cuda.set_per_process_memory_fraction(min(1., LIMIT_BYTES/capacity))
    run = Path(tempfile.mkdtemp(prefix="insulin-",dir=diag))
    result=dict(reference="3I40",device=name,torch=torch.__version__,cuda=torch.version.cuda,model_backend="rtx5080_esm2_reference",
                iptm=None,iptm_is_real_folding=False,fold_status="not_run")
    stages = [("esm2",lambda: esm_reference(torch,weights/"esm"))]
    if args.stage=="both":
        stages.append(("boltz1",lambda: boltz_reference(torch,weights/"boltz",run)))
    for key,execute in stages:
        gc.collect()
        torch.cuda.empty_cache()
        torch.cuda.reset_peak_memory_stats()
        start = time.perf_counter()
        finished = threading.Event()
        observed = []
        def sample_memory():
            while not finished.is_set():
                free,total=torch.cuda.mem_get_info(0)
                observed.append(total-free)
                finished.wait(.1)
        observer=threading.Thread(target=sample_memory,daemon=True)
        observer.start()
        try:
            stage = execute()
            torch.cuda.synchronize()
        finally:
            finished.set()
            observer.join()
        peak = torch.cuda.max_memory_reserved()
        if peak > LIMIT_BYTES:
            raise RuntimeError("PyTorch reserved memory budget exceeded")
        stage.update(elapsed_seconds=round(time.perf_counter()-start,3),peak_reserved_bytes=peak,
                     peak_allocated_bytes=torch.cuda.max_memory_allocated(),
                     sampled_cuda_used_bytes_max=max(observed,default=None),memory_sample_interval_seconds=.1)
        result[key]=stage
    if "boltz1" in result:
        result.update(model_backend="rtx5080_esm2_boltz1_reference",iptm=result["boltz1"]["iptm"],
                      iptm_is_real_folding=True,fold_status="completed")
    result["peak_reserved_bytes"]=max(result[k]["peak_reserved_bytes"] for k,_ in stages)
    result["completed_at"]=datetime.now(timezone.utc).isoformat()
    pending=run/"reference_report.tmp"
    pending.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    pending.replace(run/"reference_report.json")
    print("BIO_REFERENCE_RESULT="+json.dumps(result),flush=True)


if __name__=="__main__":
    main()

