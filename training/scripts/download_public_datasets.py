"""Audit the fixed Jain 2017 clinical cohort as transcribed in FLAb. No model fitting."""
import csv
import hashlib
import io
import json
import subprocess
from collections import defaultdict
from importlib.metadata import version
from itertools import combinations
from pathlib import Path

from anarcii import Anarcii

ROOT = Path(__file__).resolve().parents[1]
COMMIT = "e05e3f0135783ffb7de412df6a1467e7a0031911"
TABLES = {
    "aggregation/ACSINS":"d54fc2e1cc16323dd40da0b174d044b73dac3078",
    "aggregation/CSIBLI":"6f6d2b314ad65ac469756c035e6f77ef845200d0",
    "aggregation/SAS":"5dfd088a993f51f83113db99c45759756269f062",
    "aggregation/SGACSINS":"221d54054bb2b97132dbccacdf0befbfda79305d",
    "expression/HEK":"9589e7f15ec67a8d8fa67e68baba334e05722342",
    "polyreactivity/BVPELISA":"0d7ae8e1ee797325833a6780265fdccc7109cd76",
    "polyreactivity/CICRT":"b0360932d1dadc2b317b72eafc821cab5418faf6",
    "polyreactivity/ELISA":"e71eca04198ae1357016f8cee4c5022b9721dde8",
    "polyreactivity/PSR":"d30d01f2648766037ec6481d9c0ed472016b7483",
    "polyreactivity/SMACRT":"5b14181242e0baef481721ec109671252e701adb",
    "thermostability/Tm":"3295b237f05068abed6a24eb760aca717dd5c3f2",
}


def fetch_cohort():
    raw = ROOT/"data"/"jain_flab"
    raw.mkdir(parents=True,exist_ok=True)
    heavy_chains, assays, sources = {},defaultdict(set),[]
    for key, git_blob in TABLES.items():
        group, assay=key.split("/")
        filename=f"jain2017biophysical_{assay}.csv"
        url=f"https://raw.githubusercontent.com/Graylab/FLAb/{COMMIT}/data/{group}/{filename}"
        path=raw/filename
        if path.is_file():
            data=path.read_bytes()
        else:
            data=subprocess.run(["curl","--fail","--silent","--show-error","--location","--retry","3",
                                 "--connect-timeout","15","--max-time","60",url],
                                check=True,capture_output=True).stdout
        blob=hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
        if blob!=git_blob:
            raise ValueError("Unexpected source content for "+filename)
        if not path.is_file():
            path.write_bytes(data)
        rows=list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=None)))
        for row in rows:
            heavy,light=(row[k].strip().upper() for k in ("heavy","light"))
            if not heavy or not light:
                raise ValueError("Missing sequence in "+filename)
            pair=hashlib.sha256((heavy+"|"+light).encode()).hexdigest()
            heavy_chains[pair]=heavy
            assays[pair].add(assay)
        sources.append(dict(assay=assay,url=url,sha256=hashlib.sha256(data).hexdigest(),rows=len(rows)))
    return heavy_chains,assays,sources


def identity_upper_bound(a,b):
    """LCS/max length upper-bounds identities in any end-to-end gapped alignment."""
    prev=[0]*(len(b)+1)
    for residue in a:
        row=[0]
        for j,other in enumerate(b,1):
            row.append(prev[j-1]+1 if residue==other else max(prev[j],row[-1]))
        prev=row
    return prev[-1], max(len(a),len(b))


def grouped_splits(heavy):
    model=Anarcii(seq_type="antibody",mode="accuracy",cpu=True,ncpu=4)
    numbered=model.number(dict(sorted(heavy.items())))
    regions={}
    for pair, record in numbered.items():
        if record.get("error") or record.get("chain_type")!="H":
            raise ValueError("Failed to number clinical cohort record "+pair)
        region="".join(aa for (pos,_),aa in record["numbering"] if 105<=pos<=117 and aa!="-")
        if not region:
            raise ValueError("Empty IMGT CDR-H3 for clinical cohort record "+pair)
        regions[pair]=region
    if set(regions)!=set(heavy):
        raise ValueError("Incomplete cohort numbering")
    linked={pair:set() for pair in regions}
    comparisons=[]
    for a,b in combinations(sorted(regions),2):
        n,d=identity_upper_bound(regions[a],regions[b])
        comparisons.append((a,b,n,d))
        if 10*n > 7*d:
            linked[a].add(b)
            linked[b].add(a)
    components=[]
    remaining=set(regions)
    while remaining:
        todo=[min(remaining)]
        component=set()
        while todo:
            pair=todo.pop()
            if pair not in component:
                component.add(pair)
                todo.extend(linked[pair]-component)
        remaining-=component
        components.append(sorted(component))
    folds=[[] for _ in range(5)]
    assignment,group_for={},{}
    for component in sorted(components,key=lambda s:(-len(s),s[0])):
        idx=min(range(5),key=lambda i:(len(folds[i]),i))
        folds[idx].extend(component)
        for member in component:
            assignment[member]=idx
            group_for[member]=component[0]
    if not all(folds):
        raise ValueError("Five nonempty independent folds are unavailable")
    across=[(n,d) for a,b,n,d in comparisons if assignment[a]!=assignment[b]]
    if any(10*n>7*d for n,d in across):
        raise ValueError("Cross-fold identity limit exceeded")
    return dict(cluster_count=len(components),fold_sizes=list(map(len,folds)),cross_fold_pairs_checked=len(across),
                max_cross_fold_identity_upper_bound=max(n/d for n,d in across),records=[
                    dict(record_sha256=p,group=group_for[p],fold=assignment[p]+1) for p in sorted(heavy)])


def main():
    heavy,assays,sources=fetch_cohort()
    result=grouped_splits(heavy)
    result.update(study="Jain et al. PNAS 2017",doi="10.1073/pnas.1616408114",mirror_commit=COMMIT,
                  scope="Only the published Jain cohort in FLAb",numbering=f"ANARCII {version('anarcii')} IMGT 105–117",
                  grouping="Connected components above 70% global identity upper bound; deterministic size-balanced folds",
                  sources=sources,assay_rows=sum(s["rows"] for s in sources),unique_paired_sequences=len(heavy),
                  shared_across_every_assay=sum(len(a)==len(TABLES) for a in assays.values()))
    output=ROOT/"data"/"splits.json"
    temp=output.with_suffix(".tmp")
    temp.write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    temp.replace(output)
    print(json.dumps({k:v for k,v in result.items() if k not in ("sources","records")},ensure_ascii=True))


if __name__=="__main__":
    main()
