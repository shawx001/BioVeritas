"""Retrospective DSF melting-temperature benchmark for the pinned 137-antibody cohort."""
import csv
import gc
import hashlib
import json
import math
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
from Bio.SeqUtils.ProtParam import ProteinAnalysis
from scipy.stats import pearsonr, spearmanr
from transformers import AutoTokenizer, EsmModel

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = ROOT.parent/"backend"/".diagnostics"/"weights"/"esm"
ESM_SHA = "a08adabb949fa67ad3c14b509d04fd60368b35007b0095e3358f81200c4f4db0"
TM_BLOB = "3295b237f05068abed6a24eb760aca717dd5c3f2"
SEEDS = (17,37,73)


def cohort():
    manifest=json.loads((ROOT/"data/splits.json").read_text(encoding="utf-8"))
    raw=ROOT/"data/jain_flab/jain2017biophysical_Tm.csv"
    data=raw.read_bytes()
    if hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()!=TM_BLOB:
        raise ValueError("DSF source differs from the pinned public table")
    folds={row["record_sha256"]:row["fold"] for row in manifest["records"]}
    rows={}
    with raw.open(encoding="utf-8-sig",newline="") as handle:
        for row in csv.DictReader(handle):
            heavy,light=row["heavy"].strip().upper(),row["light"].strip().upper()
            key=hashlib.sha256((heavy+"|"+light).encode()).hexdigest()
            if key in rows:
                raise ValueError("Ambiguous DSF measurement")
            rows[key]=(heavy,light,float(row["Fab Tm by DSF (°C)"]),folds[key])
    if len(rows)!=137 or set(rows)!=set(folds) or set(folds.values())!=set(range(1,6)):
        raise ValueError("Cohort or fold manifest mismatch")
    return [rows[k] for k in sorted(rows)], manifest


def descriptors(seqs):
    features=[]
    for chains in seqs:
        values=[]
        for chain in chains:
            p=ProteinAnalysis(chain)
            values.extend([len(chain),p.molecular_weight(),p.isoelectric_point(),p.charge_at_pH(6),p.gravy()])
        features.append(values)
    return torch.tensor(features,dtype=torch.float32,device="cuda")


def representations(seqs):
    with (WEIGHTS/"model.safetensors").open("rb") as f:
        if hashlib.file_digest(f,"sha256").hexdigest()!=ESM_SHA:
            raise ValueError("ESM-2 digest mismatch")
    tokenizer=AutoTokenizer.from_pretrained(WEIGHTS,local_files_only=True)
    model=EsmModel.from_pretrained(WEIGHTS,local_files_only=True,torch_dtype=torch.bfloat16,
                                   add_pooling_layer=False).eval().to("cuda")
    vectors=[]
    with torch.no_grad():
        for start in range(0,len(seqs),4):
            batch=seqs[start:start+4]
            encoded=tokenizer([seq for pair in batch for seq in pair],padding=True,return_tensors="pt").to("cuda")
            embedding=model(**encoded).last_hidden_state.float()
            vectors.extend(torch.stack((embedding[2*i,1:1+len(h)].mean(0),
                                        embedding[2*i+1,1:1+len(l)].mean(0))).mean(0)
                           for i,(h,l) in enumerate(batch))
    return torch.stack(vectors)


def metrics(actual,pred):
    return dict(spearman_rho=float(spearmanr(actual,pred).statistic),pearson_r=float(pearsonr(actual,pred).statistic),
                mae_celsius=float(np.abs(actual-pred).mean()))


def evaluate(features,y,folds,model_name):
    runs=[]
    for seed in (SEEDS if model_name=="frozen_esm2_mlp" else (SEEDS[0],)):
        predictions=np.full(len(y),np.nan)
        by_fold=[]
        for fold in range(1,6):
            torch.manual_seed(seed)
            test=folds==fold
            xtr,xtest=features[~test],features[test]
            center=xtr.mean(0)
            scale=xtr.std(0,unbiased=False).clamp_min(1e-6)
            xtr,xtest=(xtr-center)/scale,(xtest-center)/scale
            target=y[~test]
            mu,sd=target.mean(),target.std(unbiased=False)
            standardized=(target-mu)/sd
            if model_name=="bulk_physchem_ridge":
                penalty=torch.eye(xtr.shape[1],device="cuda")*10
                beta=torch.linalg.solve(xtr.T@xtr+penalty,xtr.T@standardized)
                predicted=xtest@beta
            else:
                network=torch.nn.Sequential(torch.nn.Linear(xtr.shape[1],32),torch.nn.ReLU(),
                                            torch.nn.Dropout(.2),torch.nn.Linear(32,1)).to("cuda")
                optimizer=torch.optim.AdamW(network.parameters(),lr=.001,weight_decay=.01)
                for _ in range(40):
                    optimizer.zero_grad(set_to_none=True)
                    loss=torch.nn.functional.smooth_l1_loss(network(xtr).flatten(),standardized)
                    loss.backward()
                    optimizer.step()
                network.eval()
                with torch.no_grad():
                    predicted=network(xtest).flatten()
            values=(predicted*sd+mu).detach().cpu().numpy()
            predictions[test.cpu().numpy()]=values
            by_fold.append(dict(fold=fold,n=len(values),**metrics(y[test].cpu().numpy(),values)))
        if not np.isfinite(predictions).all():
            raise ValueError("A held-out prediction is missing")
        runs.append(dict(seed=seed,folds=by_fold,pooled_out_of_fold=metrics(y.cpu().numpy(),predictions)))
    return dict(runs=runs,mean_pooled_by_seed={k:statistics.mean(r["pooled_out_of_fold"][k] for r in runs)
                                               for k in runs[0]["pooled_out_of_fold"]})


def main():
    started=time.perf_counter()
    rows,manifest=cohort()
    seqs=[r[:2] for r in rows]
    device=torch.cuda.get_device_name()
    if "5080" not in device or not torch.cuda.is_bf16_supported():
        raise RuntimeError("RTX 5080 with BF16 required")
    torch.cuda.set_per_process_memory_fraction(min(1.,13_500_000_000/torch.cuda.get_device_properties(0).total_memory))
    torch.cuda.reset_peak_memory_stats()
    y=torch.tensor([r[2] for r in rows],dtype=torch.float32,device="cuda")
    folds=torch.tensor([r[3] for r in rows],device="cuda")
    results={}
    for name,feature_fn in (("bulk_physchem_ridge",descriptors),("frozen_esm2_mlp",representations)):
        t0=time.perf_counter()
        x=feature_fn(seqs)
        gc.collect()
        torch.cuda.empty_cache()
        results[name]=evaluate(x,y,folds,name)
        torch.cuda.synchronize()
        results[name]["elapsed_seconds"]=round(time.perf_counter()-t0,3)
    report=dict(scope="Retrospective DSF Tm of the fixed published Jain 2017 clinical cohort",
                status="partial_track_a",observations=len(rows),assay="Fab Tm by DSF (°C)",
                fold_sizes=manifest["fold_sizes"],source_commit=manifest["mirror_commit"],gpu=device,
                split_sha256=hashlib.sha256((ROOT/"data/splits.json").read_bytes()).hexdigest(),
                esm_weights_sha256=ESM_SHA,torch=torch.__version__,cuda=torch.version.cuda,
                peak_reserved_bytes=torch.cuda.max_memory_reserved(),peak_allocated_bytes=torch.cuda.max_memory_allocated(),
                elapsed_seconds=round(time.perf_counter()-started,3),completed_at=datetime.now(timezone.utc).isoformat(),
                evaluation="Pooled out-of-fold regression on the same five cluster folds. No external validation cohort.",
                results=results)
    path=ROOT/"reports/abdev_eval.json"
    if path.exists():
        path=ROOT/"reports/abdev_tm_reproduction.json"
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    temp.replace(path)
    print(json.dumps({name:r["mean_pooled_by_seed"] for name,r in results.items()}))


if __name__=="__main__":
    main()
