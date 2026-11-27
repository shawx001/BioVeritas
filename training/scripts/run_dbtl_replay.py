"""Fixed Mason 2021 experimental-label audit and preregistered uniform sampling replay."""
import csv
import hashlib
import json
import os
from pathlib import Path
import random
import re
from statistics import mean
import subprocess
import time
import urllib.request

from anarcii import Anarcii

TRAINING = Path(__file__).resolve().parents[1]
PROJECT = TRAINING.parent
DATA = TRAINING / "data" / "mason_2021"
REPORTS = TRAINING / "reports"
REVISION = "eec710e5af3a99b2d52e45fc858bc2a9a25b5a62"
SOURCE = "https://raw.githubusercontent.com/dahjan/DMS_opt/" + REVISION + "/"
FILES = {
    "data/mHER_H3_AgNeg.csv": "a6c1e64e722bba661a521592c5dac96ccae1525bab44d574ed092fbd6f29f7b4",
    "data/mHER_H3_AgPos.csv": "94518256505068bfdeb132f82469508637903bd6370c2f36985cf8d2a4e41bef",
    "helpers.R": "287c8b436a116f596d4116482fca6aa60bab46e98b04bccc5aaf5a639ab2fefa",
}
MATH_HASH = "023eb8815dabfe1e9e95dddcf3dbaad60b89210c521917987f7d0a8767895fef"
SEEDS = (17, 37, 73, 101, 137)


def sha(content):
    return hashlib.sha256(content).hexdigest()


def sources():
    DATA.mkdir(parents=True, exist_ok=True)
    for key, expected in FILES.items():
        path = DATA / Path(key).name
        if path.is_file():
            content = path.read_bytes()
        else:
            with urllib.request.urlopen(SOURCE + key, timeout=45) as response:
                content = response.read()
        if sha(content) != expected:
            raise ValueError(f"Source verification failed for {key}")
        if not path.is_file():
            path.write_bytes(content)


def fixed_scaffold_audit():
    """Use the paper's immutable reference record and the project's own severity rules."""
    authored = (DATA / "helpers.R").read_text(encoding="utf-8")
    chains = {}
    for key in ("Her_VH", "Her_VK"):
        declaration = re.search(key + r"\s*<<-\s*paste0\(([^)]+)\)", authored)
        chains[key] = "".join(re.findall(r'"([A-Z]+)"', declaration.group(1)))
    h3 = re.search(r'Her_CDRH3\s*<<-\s*"([A-Z]+)"', authored).group(1)
    if chains["Her_VH"].count(h3) != 1:
        raise ValueError("Unresolved library segment on the source reference")
    first = chains["Her_VH"].index(h3) + 1
    last = first + len(h3) - 1
    numbers = Anarcii(seq_type="antibody", mode="accuracy", cpu=True, ncpu=2).number(chains)
    regions = {}
    for key, rec in numbers.items():
        if rec.get("error") or rec["chain_type"] != {"Her_VH": "H", "Her_VK": "K"}[key]:
            raise ValueError("Reference numbering failed")
        index = rec["query_start"]
        indexed = []
        for (number, _), aa in rec["numbering"]:
            if aa == "-":
                continue
            if chains[key][index] != aa:
                raise ValueError("Numbering out of register")
            index += 1
            indexed.append((number, index))
        spans = []
        for name, low, high in [("CDR1", 27, 38), ("CDR2", 56, 65), ("CDR3", 105, 117)]:
            region = [raw for pos, raw in indexed if low <= pos <= high]
            spans.append(dict(name=name, start=min(region), end=max(region)))
        regions[key] = spans
    engine = PROJECT / "frontend" / "src" / "lib" / "bioScienceMath.ts"
    if sha(engine.read_bytes()) != MATH_HASH:
        raise ValueError("The project's reference QC engine changed; revalidate this audit.")
    # Compile and apply only to the fixed author reference; do not execute the source R script.
    js = """
const fs = require('node:fs');
const {buildSync} = require('esbuild');
const config = JSON.parse(fs.readFileSync(0, 'utf8'));
const src = buildSync({entryPoints:['src/lib/bioScienceMath.ts'],bundle:true,
                       platform:'node',format:'cjs',write:false}).outputFiles[0].text;
const mod = {exports:{}};
new Function('module','exports',src)(mod,mod.exports);
const result = mod.exports.analyzeAntibodySequence(config.h,config.l,config.rh,config.rl);
process.stdout.write(JSON.stringify(result.liabilities.filter(x=>x.in_cdr &&
  ['blocker','high'].includes(x.severity)).map(x=>({chain:x.chain, start:x.position,
  stop:x.position+x.motif.length-1,severity:x.severity}))));
"""
    config = dict(h=chains["Her_VH"], l=chains["Her_VK"], rh=regions["Her_VH"], rl=regions["Her_VK"])
    response = subprocess.run(["node", "-e", js], input=json.dumps(config),
                              cwd=PROJECT / "frontend", capture_output=True, check=True, text=True)
    invariant = [hit for hit in json.loads(response.stdout) if
                 hit["chain"] == "VL" or hit["stop"] < first or hit["start"] > last]
    if not invariant:
        raise ValueError("Joint endpoint needs per-observation adjudication; no fixed exclusion demonstrated.")
    return {"numbering": "ANARCII IMGT", "engine_sha256": MATH_HASH,
            "fixed_high_or_blocker_cdr_hits_outside_variable_region": len(invariant),
            "scope": "Fixed reference of the two H3-only author label files. At least one shared "
                     "CDR quality exclusion is outside the varying segment. The conjunctive "
                     "endpoint is false for every observation independently of binding and pI."}


def read_labels():
    observations = {}
    rows = 0
    for name, label in [("mHER_H3_AgNeg.csv", 0), ("mHER_H3_AgPos.csv", 1)]:
        with (DATA / name).open(encoding="utf-8", newline="") as stream:
            for row in csv.DictReader(stream):
                seq = row["AASeq"]
                if not re.fullmatch("[ACDEFGHIKLMNPQRSTVWY]{10}", seq) or int(row["AgClass"]) != label:
                    raise ValueError("Unexpected author table schema")
                identifier = sha(seq.encode("ascii"))
                observations.setdefault(identifier, set()).add(label)
                rows += 1
    eligible = {key: next(iter(values)) for key, values in observations.items() if len(values) == 1}
    return eligible, dict(input_rows=rows, distinct_records=len(observations),
                          conflicting_labels_excluded=len(observations)-len(eligible),
                          unique_unambiguous_records=len(eligible), binding_positive=sum(eligible.values()))


def publish(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def main():
    start = time.perf_counter()
    sources()
    reference = fixed_scaffold_audit()
    labels, cohort = read_labels()
    population = sorted(labels)
    raw = []
    by_seed = []
    for seed in SEEDS:
        indices = random.Random(seed).sample(population, 64)
        cumulative_binding = 0
        cumulative_joint = 0
        rounds = []
        for number, identifier in enumerate(indices, 1):
            bind = labels[identifier]
            cumulative_binding += bind
            # The reference audit above raises if the shared exclusion does not apply.
            joint = bool(bind and reference["fixed_high_or_blocker_cdr_hits_outside_variable_region"] == 0)
            cumulative_joint += int(joint)
            raw.append(dict(seed=seed, draw=number, record_sha256=identifier,
                            observed_ag_class=bind, joint_pass=joint))
            if number % 16 == 0:
                rounds.append(dict(round=number // 16, cumulative_assays=number,
                                   cumulative_binding_hits=cumulative_binding,
                                   cumulative_binding_hit_rate_pct=100*cumulative_binding/number,
                                   cumulative_joint_hits=cumulative_joint,
                                   cumulative_joint_hit_rate_pct=100*cumulative_joint/number))
        by_seed.append(dict(seed=seed, rounds=rounds))
    round_means = [dict(cumulative_assays=16*(r+1),
                        mean_cumulative_joint_hits=mean(s["rounds"][r]["cumulative_joint_hits"] for s in by_seed),
                        mean_cumulative_binding_hit_rate_pct=mean(s["rounds"][r]["cumulative_binding_hit_rate_pct"]
                                                                  for s in by_seed)) for r in range(4)]
    content = "".join(json.dumps(row, separators=(",", ":")) + "\n" for row in raw).encode()
    artifact = "mason_random_observations_" + sha(content)[:16] + ".jsonl"
    REPORTS.mkdir(exist_ok=True)
    publish(REPORTS / artifact, content)
    report = dict(experiment="Mason HER2 historical assay replay", status="partial",
                  doi="10.1038/s41551-021-00699-9", source_commit=REVISION, source_sha256=FILES,
                  cohort=cohort, endpoint_audit=reference, random_baseline=by_seed,
                  random_round_means=round_means, selection="Uniform without replacement over "
                  "unambiguous historical sequence IDs. Each seed starts with no observations.",
                  observed_positive_label="AgClass=1 in the authors' sorted-library data, not a quantitative KD",
                  executed_arms=["Random_WetLab"], unexecuted_arms=["ZeroShot_ESM2","BioVeritas_DBTL_ActiveLearning"],
                  matched_hit_experiment_savings_pct=None,
                  savings_reason="There is no attainable positive joint-hit target. Binding alone is secondary.",
                  outputs_sha256=sha(content), raw_observations_file=artifact,
                  script_sha256=sha(Path(__file__).read_bytes()), elapsed_seconds=round(time.perf_counter()-start,3),
                  execution_device="CPU; no protein model was run in this replay")
    publish(REPORTS / "dbtl_replay.json", (json.dumps(report, indent=2)+"\n").encode())
    print(json.dumps(dict(cohort=cohort, reference=reference, round_means=round_means, raw_sha256=sha(content))))


if __name__ == "__main__":
    main()
