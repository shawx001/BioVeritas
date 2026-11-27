"""Rebuild historical measurements solely from the recorded clinical blind-fold predictions."""
import json
import math
import shutil
from datetime import datetime, timezone

import numpy as np
from scipy.stats import rankdata
from clinical_panel_data import (ANY, ASSAYS, CLASSIFICATIONS, COUNT, GROUPS, OUT, REGRESSIONS, RULES,
                                 SEEDS, SPLIT_SHA, TRAINING, panel, sha, write_json)


def corr(a,b):
    return float(np.corrcoef(a,b)[0,1]) if len(a)>1 and np.ptp(a)>0 and np.ptp(b)>0 else None


def continuous(a,b):
    return dict(n=len(a),spearman_rho=corr(rankdata(a),rankdata(b)),pearson_r=corr(a,b),
                mae=float(np.abs(a-b).mean()))


def auc(labels, prob):
    n1=int(labels.sum())
    n0=len(labels)-n1
    return float((rankdata(prob)[labels].sum()-n1*(n1+1)/2)/(n1*n0)) if n0*n1 else None


def ef(labels, scores):
    if not labels.sum():
        return None
    k=math.ceil(.10*len(scores))
    edge=np.sort(scores)[-k]
    ahead=scores>edge
    equal=scores==edge
    expected=labels[ahead].sum()+(k-ahead.sum())*labels[equal].mean()
    return float((expected/k)/labels.mean())


def classification(labels, prob):
    labels=np.asarray(labels,dtype=bool)
    bins=np.minimum((prob*10).astype(int),9)
    ece=sum(float(np.abs(prob[bins==i].mean()-labels[bins==i].mean()))*int((bins==i).sum())/len(labels)
            for i in np.unique(bins))
    order=np.argsort(-prob,kind="stable")
    end=np.r_[np.where(np.diff(prob[order])!=0)[0],len(labels)-1]
    tp=labels[order].cumsum()[end]
    ap=float(np.dot(np.diff(np.r_[0,tp]),tp/(end+1))/labels.sum()) if labels.sum() else None
    return dict(n=len(labels),positives=int(labels.sum()),auroc=auc(labels,prob),average_precision=ap,
                brier=float(((prob-labels)**2).mean()),ece_10_equal_width=float(ece),
                ef10_risk=ef(labels,prob),ef10_below_cutoff=ef(~labels,-prob),top_n=math.ceil(.10*len(labels)))


def scores(p,r,b,idx):
    zero=p["reg"][COUNT][idx]==0
    return dict(regression={a:continuous(p["reg"][a][idx],r[idx,j]) for j,a in enumerate(REGRESSIONS)},
                zero_group_flag_enrichment=dict(n=len(idx),zero_flags=int(zero.sum()),
                    top_n=math.ceil(.10*len(idx)),ef10=ef(zero,-r[idx,REGRESSIONS.index(COUNT)]),
                    ranking_score="Ascending held-out prediction of the four-group count"),
                flag={a:classification(p["binary"][a][idx],b[idx,j]) for j,a in enumerate(CLASSIFICATIONS)})


def bootstrap_risk(p,b):
    rng=np.random.default_rng(20261127)
    clusters=[np.flatnonzero(p["groups"]==g) for g in sorted(set(p["groups"]))]
    values=[]
    for _ in range(2000):
        sample=np.concatenate([clusters[i] for i in rng.integers(0,len(clusters),len(clusters))])
        stat=auc(p["binary"][ANY][sample],b[sample,CLASSIFICATIONS.index(ANY)])
        if stat is not None:
            values.append(stat)
    return dict(metric=ANY+" AUROC",method="Percentile bootstrap of entire CDR-H3 components, fixed OOF predictions",
                eligible_draws=len(values),seed=20261127,ci95=np.quantile(values,[.025,.975]).tolist())


def read_system(p,name):
    path=OUT/(name+"_oof.json")
    raw=json.loads(path.read_text("utf-8"))
    run=json.loads((OUT/(name+"_run.json")).read_text("utf-8"))
    if run["predictions_sha256"]!=sha(path) or run["split_sha256"]!=SPLIT_SHA:
        raise ValueError("Provenance mismatch for "+name)
    seeds=SEEDS if name in ("B1","Ours") else (SEEDS[0],)
    if len(raw)!=137*len(seeds):
        raise ValueError("Incomplete clinical predictions")
    key={(row["record_sha256"],row["seed"]):row for row in raw}
    rr=[]; bb=[]
    for seed in seeds:
        rows=[key[(i,seed)] for i in p["ids"]]
        if [row["fold"] for row in rows]!=p["folds"].tolist():
            raise ValueError("A record was predicted in the wrong fold")
        rr.append([[row["regression"][a] for a in REGRESSIONS] for row in rows])
        bb.append([[row["probability"][a] for a in CLASSIFICATIONS] for row in rows])
    rr=np.asarray(rr); bb=np.asarray(bb)
    if not np.isfinite(rr).all() or not np.isfinite(bb).all() or bb.min()<0 or bb.max()>1:
        raise ValueError("Invalid held-out output")
    idx=np.arange(len(p["ids"]))
    r=rr.mean(0); b=bb.mean(0)
    report=dict(execution=run,raw_predictions=path.relative_to(TRAINING).as_posix(),
                pooled_oof=scores(p,r,b,idx),fold_metrics={
                    str(fold):scores(p,r,b,np.where(p["folds"]==fold)[0]) for fold in range(1,6)},
                by_seed={str(seed):scores(p,rs,bs,idx) for seed,rs,bs in zip(seeds,rr,bb)},
                primary_uncertainty=bootstrap_risk(p,b))
    if len(seeds)>1:
        aggregated=[]
        rstd=rr.std(0,ddof=1); bstd=bb.std(0,ddof=1)
        for i,digest in enumerate(p["ids"]):
            aggregated.append(dict(record_sha256=digest,fold=int(p["folds"][i]),
                regression_mean=dict(zip(REGRESSIONS,r[i].tolist())),
                regression_seed_std=dict(zip(REGRESSIONS,rstd[i].tolist())),
                probability_mean=dict(zip(CLASSIFICATIONS,b[i].tolist())),
                probability_seed_std=dict(zip(CLASSIFICATIONS,bstd[i].tolist()))))
        artifact=OUT/(name+"_ensemble.json")
        write_json(artifact,aggregated)
        report["ensemble_evidence"]=dict(path=artifact.relative_to(TRAINING).as_posix(),sha256=sha(artifact),
            interpretation="Per-record sample SD (ddof=1) across seeds on the same training fold; excludes assay noise.")
        report["seed_mean_and_sample_sd"]={}
        for category in ("regression","flag"):
            report["seed_mean_and_sample_sd"][category]={}
            for assay,stats in report["pooled_oof"][category].items():
                ag={}
                for stat in stats:
                    if stat in ("n","positives","top_n"):
                        continue
                    values=[s[category][assay][stat] for s in report["by_seed"].values()]
                    if all(v is not None for v in values):
                        ag[stat]={"mean":float(np.mean(values)),"std":float(np.std(values,ddof=1))}
                report["seed_mean_and_sample_sd"][category][assay]=ag
    return report


def main():
    p=panel()
    systems={name:read_system(p,name) for name in ("B0","B1","B2","Ours")}
    archive=TRAINING/"reports/abdev_tm_v1.json"
    dest=TRAINING/"reports/abdev_eval.json"
    prior_sha="bbc0f15943ac78de5382e9333af9105bd476867997deee092659040c5a1eb488"
    if not archive.exists():
        if sha(dest)!=prior_sha:
            raise ValueError("The previous DSF report has changed")
        shutil.copyfile(dest,archive)
    if sha(archive)!=prior_sha:
        raise ValueError("Legacy DSF archive checksum mismatch")
    rows=[]
    for i,digest in enumerate(p["ids"]):
        rows.append(dict(record_index=i,record_sha256=digest,fold=int(p["folds"][i]),cluster=p["groups"][i],
                    assays={a:float(p["reg"][a][i]) for a in ASSAYS},assay_flags={a:bool(p["binary"][a][i]) for a in RULES},
                    group_flags={g:bool(p["observed_groups"][g][i]) for g in GROUPS},
                    group_count=int(p["reg"][COUNT][i]),group_count_ge2=bool(p["binary"][ANY][i])))
    labels=OUT/"labels_and_folds.json"
    write_json(labels,rows)
    evidence={}
    for pattern in ("clinical_panel_*.py","report_clinical_panel.py","evaluate_clinical_tm.py"):
        for script in sorted((TRAINING/"scripts").glob(pattern)):
            evidence[script.name]=sha(script)
    reference=TRAINING/"data/jain_original/hic_provenance.json"
    if sha(reference)!="50ed205ce2fa9b36859aacb409ee5ed2712782e8bb2bbda2820576bde7b3b7a2":
        raise ValueError("Original-study HIC corroboration record changed")
    report=dict(version=2,scope="Retrospective Jain 2017 clinical assay cross-validation",
        recorded_at=datetime.now(timezone.utc).isoformat(),assay_observations=137*len(ASSAYS),unique_records=137,
        split_sha256=SPLIT_SHA,fold_sizes=p["manifest"]["fold_sizes"],clusters=121,
        heldout_design="Five fixed CDR-H3 component folds. Supervised fits never see the target fold. No prospective or external cohort.",
        data_sources=p["sources"],assay_columns=p["columns"],paper="https://doi.org/10.1073/pnas.1616408114",
        original_crosscheck=dict(path=reference.relative_to(TRAINING).as_posix(),sha256=sha(reference),
             coverage="137/137 exact VH/VL matches to original Dataset S2; 9/9 HIC values checked against original Table S1 at mirror precision. Full original Dataset S3 assay concordance was not verified."),
        primary_endpoint=dict(name=ANY,n=137,positives=int(p["binary"][ANY].sum()),
             group_count_histogram=np.bincount(p["reg"][COUNT],minlength=5).tolist(),groups=GROUPS,
             ties_at_displayed_boundary={a:int((p["reg"][a]==cutoff).sum()) for a,(_,cutoff) in RULES.items()},
             threshold_origin="Authors' worst-decile boundaries from 48 approved antibodies in this same historical panel; the held-out comparison does not validate these boundaries in an independent cohort.",
             threshold_rules=RULES,interpretation="Strict comparisons to printed Table 1 central estimates on the fixed FLAb values. OR within each of four groups, sum across groups, then >=2. Counts may differ from full-precision original calculations; this is a biophysical warning endpoint. Tm and HEK have no Table 1 cutoff."),
        labels=dict(path=labels.relative_to(TRAINING).as_posix(),sha256=sha(labels)),
        legacy_dsftm_report=dict(path=archive.relative_to(TRAINING).as_posix(),sha256=prior_sha),
        metrics=dict(aggregation="Pooled OOF metrics on seed-ensemble means where present. Per-fold/per-seed scores reported separately.",
                     calibration="Raw supervised probabilities; ECE is the sample-weighted absolute observed-minus-predicted gap in 10 fixed-width bins. Brier is probability MSE.",
                     enrichment="ceil(0.10*n) highest-risk or lowest-risk, compared to class prevalence, with fractional membership at cutoff ties.",
                     bootstrap="Fixed-prediction interval excludes uncertainty from refitting in new cohorts.",
                     missing="No binary measurements or enrichment claims for HEK or Tm; all twelve raw tables contain 137 finite numeric transcriptions."),
        model_definitions=dict(B0="22 chain-level descriptors: length, molecular weight, pI, charge at pH6, GRAVY, maximum nine-residue Kyte-Doolittle mean, and IMGT CDR counts for N[^P][ST], N[GST], D[GS], M, W per chain. Ridge squared loss / L2 logistic with unpenalized intercept, penalty 10.",
             B1="Pinned ESM-2 650M, frozen. Mean residues per chain, then mean chains. Independent 32-unit MLP per endpoint, dropout 0.2, AdamW lr .001, 40 full-batch epochs, fold-training-only feature normalizations.",
             B2="Independent 650M LoRA fits per regression or binary endpoint (including count and >=2). Mean residue pooling on paired chains. Each fit is independent, one seed.",
             Ours="Upper 12 ESM-2 layers and rank-16 LoRA. Shared regression and flag heads, learned attention logits with log(2) IMGT CDR prior. Sum of mean standardized smooth-L1 and mean BCE. All endpoints observed on the pinned cohort. Three independent seed fits."),
        execution_scripts_sha256=evidence,results=systems)
    write_json(dest,report)
    print("Verified",dest,sha(dest))
    for name,s in systems.items():
        print(name,s["pooled_oof"]["flag"][ANY])


if __name__=="__main__":
    main()
