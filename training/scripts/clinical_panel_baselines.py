"""Historical controls for the checksum-pinned Jain clinical cohort."""
import argparse
import re
import time

import numpy as np
import torch
from anarcii import Anarcii
from Bio.SeqUtils import ProtParamData
from Bio.SeqUtils.ProtParam import ProteinAnalysis
from scipy.optimize import minimize
from scipy.special import expit

from clinical_panel_data import CLASSIFICATIONS, OUT, REGRESSIONS, SEEDS, SPLIT_SHA, panel, sha, write_json


def physicochemical(data):
    chains = {f"{i}-{c}": s for i, pair in enumerate(data["pairs"]) for c, s in enumerate(pair)}
    numbered = Anarcii(seq_type="antibody", mode="accuracy", cpu=True, ncpu=4).number(chains)
    blocks = []
    for i, pair in enumerate(data["pairs"]):
        values = []
        for c, chain in enumerate(pair):
            regions = numbered[f"{i}-{c}"]
            if regions.get("error") or regions["chain_type"] not in (("H",) if c == 0 else ("K", "L")):
                raise ValueError("Failed to verify fixed clinical chain numbering")
            cdrs = ["".join(aa for (pos, _), aa in regions["numbering"] if lo <= pos <= hi and aa != "-")
                    for lo, hi in ((27, 38), (56, 65), (105, 117))]
            if not all(cdrs):
                raise ValueError("Missing IMGT CDR")
            protein = ProteinAnalysis(chain)
            kyte = np.array([ProtParamData.kd[aa] for aa in chain])
            values.extend([len(chain), protein.molecular_weight(), protein.isoelectric_point(),
                           protein.charge_at_pH(6.), protein.gravy(),
                           np.convolve(kyte, np.ones(9) / 9, mode="valid").max()])
            for pattern in ("N[^P][ST]", "N[GST]", "D[GS]", "M", "W"):
                values.append(sum(len(re.findall("(?=" + pattern + ")", region)) for region in cdrs))
        blocks.append(values)
    return np.asarray(blocks)


def fixed_frozen_features(data):
    from evaluate_clinical_tm import ESM_SHA, representations
    start = time.perf_counter()
    torch.cuda.reset_peak_memory_stats()
    x = representations(data["pairs"]).detach().cpu().numpy()
    info = dict(gpu=torch.cuda.get_device_name(), torch=torch.__version__, cuda=torch.version.cuda,
                elapsed_seconds=time.perf_counter()-start, peak_reserved_bytes=torch.cuda.max_memory_reserved(),
                peak_allocated_bytes=torch.cuda.max_memory_allocated(), shape=list(x.shape),
                esm_sha256=ESM_SHA, source_split_sha256=SPLIT_SHA)
    return x, info


def ridge(x, test, targets, binary):
    if binary:
        def objective(theta):
            scores = x @ theta[:-1] + theta[-1]
            residue = expit(scores) - targets
            value = np.sum(np.logaddexp(0., scores) - targets*scores) + 5.*np.dot(theta[:-1], theta[:-1])
            return value, np.r_[x.T @ residue + 10.*theta[:-1], residue.sum()]
        fit = minimize(objective, np.zeros(x.shape[1]+1), jac=True, method="L-BFGS-B",
                       options={"maxiter": 500, "gtol": 1e-7})
        if not fit.success:
            raise RuntimeError(fit.message)
        return expit(test @ fit.x[:-1] + fit.x[-1])
    avg = targets.mean()
    coef = np.linalg.solve(x.T @ x + 10.*np.eye(x.shape[1]), x.T @ (targets - avg))
    return test @ coef + avg


def probe(x, test, targets, binary, seed):
    torch.manual_seed(seed)
    target = torch.as_tensor(targets.copy(), dtype=torch.float32)
    mu, sd = (0., 1.) if binary else (target.mean(), target.std(unbiased=False).clamp_min(1e-6))
    train = torch.as_tensor(x, dtype=torch.float32)
    network = torch.nn.Sequential(torch.nn.Linear(x.shape[1], 32), torch.nn.ReLU(),
                                  torch.nn.Dropout(.2), torch.nn.Linear(32, 1))
    optimizer = torch.optim.AdamW(network.parameters(), lr=.001, weight_decay=.01)
    loss_fn = torch.nn.functional.binary_cross_entropy_with_logits if binary else torch.nn.functional.smooth_l1_loss
    for _ in range(40):
        optimizer.zero_grad(set_to_none=True)
        loss_fn(network(train).flatten(), (target - mu)/sd).backward()
        optimizer.step()
    network.eval()
    with torch.no_grad():
        output = network(torch.as_tensor(test, dtype=torch.float32)).flatten()
        return (output.sigmoid() if binary else output*sd + mu).numpy()


def produce(name, data, features):
    rows = []
    for fold in range(1, 6):
        tr = data["folds"] != fold
        x, test = features[tr], features[~tr]
        mu, sd = x.mean(0), x.std(0).clip(1e-6)
        x, test = (x-mu)/sd, (test-mu)/sd
        for seed in (SEEDS if name == "B1" else (SEEDS[0],)):
            predictions = {}
            for category, keys in (("reg", REGRESSIONS), ("binary", CLASSIFICATIONS)):
                predictions[category] = {}
                for key in keys:
                    targets = data[category][key][tr].astype(np.float64)
                    binary = category == "binary"
                    pred = probe(x, test, targets, binary, seed) if name == "B1" else ridge(x, test, targets, binary)
                    predictions[category][key] = pred
            for offset, i in enumerate(np.where(~tr)[0]):
                rows.append(dict(record_sha256=data["ids"][i], fold=fold, seed=seed,
                                 regression={k:float(v[offset]) for k,v in predictions["reg"].items()},
                                 probability={k:float(v[offset]) for k,v in predictions["binary"].items()}))
    return rows


def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("model", choices=["B0", "B1"])
    args = parser.parse_args()
    torch.set_num_threads(4)
    data = panel()
    started = time.perf_counter()
    if args.model == "B0":
        x, feature_info = physicochemical(data), {"extractor": "ANARCII IMGT 2.0.8 and Biopython 1.84"}
    else:
        x, feature_info = fixed_frozen_features(data)
    rows = produce(args.model, data, x)
    write_json(OUT / (args.model + "_oof.json"), rows)
    write_json(OUT / (args.model + "_run.json"), dict(split_sha256=SPLIT_SHA, feature_run=feature_info,
               elapsed_seconds=time.perf_counter()-started, probe_device="CPU", feature_dimensions=x.shape[1],
               seeds=SEEDS if args.model == "B1" else [], predictions_sha256=sha(OUT/(args.model+"_oof.json"))))


if __name__ == "__main__":
    main()
