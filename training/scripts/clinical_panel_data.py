"""Inputs for the historical Jain 2017 137-antibody panel comparison."""
import csv
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np

TRAINING = Path(__file__).resolve().parents[1]
SPLIT_SHA = "f5601424146778f7b8de1b90090312a1db26fcfe5d842316b989302b6cca4eca"
SEEDS = (17, 37, 73)
ASSAYS = ("ACSINS", "BVPELISA", "CICRT", "CSIBLI", "ELISA", "HEK", "HICRT", "PSR",
          "SAS", "SGACSINS", "SMACRT", "Tm")
# Strict comparisons to the displayed central estimates of Jain Table 1.
RULES = {"ACSINS": (">", 11.8), "BVPELISA": (">", 4.3), "CICRT": (">", 10.1),
         "CSIBLI": (">", .01), "ELISA": (">", 1.9), "PSR": (">", .27),
         "SAS": (">", .08), "SGACSINS": ("<", 370.), "SMACRT": (">", 12.8), "HICRT": (">", 11.7)}
GROUPS = {"g1": ["PSR", "ACSINS", "CSIBLI", "CICRT"],
          "g2": ["SGACSINS", "SMACRT", "HICRT"],
          "g3": ["BVPELISA", "ELISA"], "g4": ["SAS"]}
COUNT = "table1_group_count"
ANY = "table1_group_count_ge2"
REGRESSIONS = (*ASSAYS, COUNT)
CLASSIFICATIONS = (*RULES, ANY)
OUT = TRAINING / "reports" / "clinical_panel"
HIC_FILE = "jain2017biophyscial_HICRT.csv"
HIC_SHA = "ae77930722c9b7a6d48dc5c7e381fe9344a635280e840b5718407855ea2f3e99"
HIC_URL = "https://raw.githubusercontent.com/Graylab/FLAb/e05e3f0135783ffb7de412df6a1467e7a0031911/data/aggregation/" + HIC_FILE


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def panel():
    path = TRAINING / "data/splits.json"
    if sha(path) != SPLIT_SHA:
        raise ValueError("Clinical split manifest differs from the fixed 137-record experiment")
    manifest = json.loads(path.read_text("utf-8"))
    records = sorted(manifest["records"], key=lambda r: r["record_sha256"])
    ids = [r["record_sha256"] for r in records]
    if len(ids) != 137 or len(set(ids)) != len(ids):
        raise ValueError("Unexpected panel membership")
    folds = np.array([r["fold"] for r in records])
    groups = np.array([r["group"] for r in records])
    if len(set(groups)) != 121 or any(len(set(folds[groups == g])) != 1 for g in groups):
        raise ValueError("CDR-H3 cluster membership inconsistent")
    source = {s["assay"]: s for s in manifest["sources"]}
    source["HICRT"] = {"assay": "HICRT", "sha256": HIC_SHA, "url": HIC_URL, "rows": 137,
                       "git_blob": "968a7bb607de1b8cd2a723e0a2b3a480d22eccde"}
    chains, labels, columns = {}, {}, {}
    for assay in ASSAYS:
        raw = TRAINING / "data/jain_flab" / f"jain2017biophysical_{assay}.csv"
        if assay == "HICRT":
            raw = raw.with_name(HIC_FILE)
        if sha(raw) != source[assay]["sha256"]:
            raise ValueError(f"{assay} failed its source checksum")
        measurements = {}
        with raw.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream)
            measurement, = set(reader.fieldnames) - {"heavy", "light", "fitness"}
            columns[assay] = measurement
            for row in reader:
                pair = tuple(row[k].strip().upper() for k in ("heavy", "light"))
                key = hashlib.sha256("|".join(pair).encode()).hexdigest()
                if key in measurements or not row[measurement].strip():
                    raise ValueError(f"Missing or repeated measurement for {assay}/{key}")
                measurements[key] = float(row[measurement])
                chains[key] = pair
        if set(measurements) != set(ids):
            raise ValueError(f"{assay} lacks the expected 137 pairs")
        labels[assay] = np.array([measurements[key] for key in ids])
        if not np.isfinite(labels[assay]).all():
            raise ValueError(f"{assay} contains a nonfinite assay result")
    flags = {a: (labels[a] < threshold if direction == "<" else labels[a] > threshold)
             for a, (direction, threshold) in RULES.items()}
    group_values = {g: np.logical_or.reduce([flags[a] for a in members])
                    for g, members in GROUPS.items()}
    labels[COUNT] = np.stack(list(group_values.values())).sum(0)
    flags[ANY] = labels[COUNT] >= 2
    return dict(ids=ids, folds=folds, groups=groups, pairs=[chains[k] for k in ids],
                reg=labels, binary=flags, observed_groups=group_values, manifest=manifest,
                columns=columns, sources=source)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                    encoding="utf-8")
    temp.replace(path)


if __name__ == "__main__":
    file = TRAINING / "data/jain_flab" / HIC_FILE
    if not file.exists():
        payload = subprocess.run(["curl.exe", "--fail", "--silent", "--show-error", "--location",
                                  "--retry", "3", "--max-time", "60", HIC_URL],
                                 check=True, capture_output=True).stdout
        if hashlib.sha256(payload).hexdigest() != HIC_SHA:
            raise ValueError("HIC source download failed its fixed checksum")
        with file.open("xb") as target:
            target.write(payload)
    verified = panel()
    print(json.dumps({"cohort": len(verified["ids"]), "assays": len(ASSAYS),
                      "risk_positive": int(verified["binary"][ANY].sum()), "split_sha256": SPLIT_SHA}))
