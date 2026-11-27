"""Run independent historical fold comparisons. Only the pinned Jain cohort is accepted."""
import argparse
import gc
import hashlib
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from anarcii import Anarcii
from peft import LoraConfig, get_peft_model
from peft.tuners.lora.layer import LoraLayer
from transformers import AutoTokenizer, EsmModel

from clinical_panel_data import CLASSIFICATIONS, OUT, REGRESSIONS, SEEDS, SPLIT_SHA, TRAINING, panel, sha, write_json

EPOCHS = 2
BATCH = 8
ESM_SHA = "a08adabb949fa67ad3c14b509d04fd60368b35007b0095e3358f81200c4f4db0"
TASKS = [("regression", a) for a in REGRESSIONS] + [("probability", a) for a in CLASSIFICATIONS]


def tokens_for_panel(p, tokenizer):
    chains = {f"{i}-{c}": s for i, pair in enumerate(p["pairs"]) for c, s in enumerate(pair)}
    numbered = Anarcii(seq_type="antibody", mode="accuracy", cpu=True, ncpu=4).number(chains)
    heavy, light = zip(*p["pairs"])
    tokens = tokenizer(list(heavy), list(light), padding=True, return_tensors="pt",
                       return_special_tokens_mask=True)
    residue = tokens["attention_mask"].bool() & ~tokens["special_tokens_mask"].bool()
    cdr = torch.zeros_like(residue)
    for i, pair in enumerate(p["pairs"]):
        for c, sequence in enumerate(pair):
            rec = numbered[f"{i}-{c}"]
            if rec.get("error") or rec["chain_type"] not in (("H",) if c == 0 else ("K", "L")):
                raise ValueError("Cannot number a clinical chain")
            pos_in_seq = rec["query_start"]
            offset = 1 if c == 0 else len(pair[0])+2
            expected = tokenizer.convert_tokens_to_ids(list(sequence))
            if tokens["input_ids"][i, offset:offset+len(sequence)].tolist() != expected:
                raise ValueError("Clinical chain/token correspondence failed")
            for (pos, _), aa in rec["numbering"]:
                if aa == "-":
                    continue
                if sequence[pos_in_seq] != aa:
                    raise ValueError("IMGT residue correspondence failed")
                cdr[i, offset+pos_in_seq] = 27<=pos<=38 or 56<=pos<=65 or 105<=pos<=117
                pos_in_seq += 1
            if pos_in_seq != rec["query_end"]+1:
                raise ValueError("IMGT span mismatch")
    if (cdr & ~residue).any() or not (cdr.sum(1)>0).all():
        raise ValueError("CDR mask contains a special token or has an empty clinical record")
    return tokens, residue, cdr


def prepare(p):
    folder = TRAINING.parent/"backend/.diagnostics/weights/esm"
    if sha(folder/"model.safetensors") != ESM_SHA:
        raise ValueError("ESM checkpoint mismatch")
    tokenizer = AutoTokenizer.from_pretrained(folder, local_files_only=True)
    tokens, residue, cdr = tokens_for_panel(p, tokenizer)
    residue, cdr = residue.cuda(), cdr.cuda()
    frozen = EsmModel.from_pretrained(folder, local_files_only=True, torch_dtype=torch.bfloat16,
                                      add_pooling_layer=False).eval().cuda()
    frozen.requires_grad_(False)
    mask = tokens["attention_mask"].cuda()
    ext = frozen.get_extended_attention_mask(mask, mask.shape)
    bottom = []
    with torch.no_grad():
        for start in range(0, len(mask), BATCH):
            sl = slice(start, start+BATCH)
            hidden = frozen.embeddings(input_ids=tokens["input_ids"][sl].cuda(), attention_mask=mask[sl])
            for layer in frozen.encoder.layer[:21]:
                hidden = layer(hidden, attention_mask=ext[sl])[0]
            bottom.append(hidden.detach())
    hidden21 = torch.cat(bottom)
    del bottom
    target_names = [name for name, _ in frozen.named_modules()
                    if name.startswith("encoder.layer.") and int(name.split(".")[2])>=21
                    and name.split(".")[-1] in {"query", "key", "value", "dense"}]
    if len(target_names)!=72:
        raise ValueError("Expected six LoRA modules in each of the final twelve ESM layers")
    model = get_peft_model(frozen, LoraConfig(r=16, lora_alpha=32, lora_dropout=.1,
                                              target_modules=target_names, bias="none"))
    adapters = [m for m in model.modules() if isinstance(m, LoraLayer)]
    if len(adapters)!=72:
        raise ValueError("Incorrect number of installed LoRA modules")
    return frozen, adapters, hidden21, ext, residue, cdr


def fit(p, cache, model_name, fold, seed, tasks):
    base, adapters, hidden21, ext, residue, cdr = cache
    torch.manual_seed(seed)
    for module in adapters:
        module.reset_lora_parameters("default", True)
    multi = model_name == "Ours"
    width = hidden21.shape[-1]
    head = torch.nn.Linear(width, len(tasks)).cuda()
    attention = torch.nn.Linear(width, 1, bias=False).cuda() if multi else None
    params = [par for par in base.parameters() if par.requires_grad]+list(head.parameters())
    if multi:
        params.extend(attention.parameters())
    optimizer = torch.optim.AdamW(params, lr=.0002, weight_decay=.01)
    tr = np.where(p["folds"] != fold)[0]
    te = np.where(p["folds"] == fold)[0]
    numeric = np.array([category=="regression" for category, _ in tasks])
    raw = np.column_stack([p["reg" if category=="regression" else "binary"][a][tr] for category,a in tasks])
    mu, sd = np.zeros(len(tasks)), np.ones(len(tasks))
    if numeric.any():
        mu[numeric] = raw[:,numeric].mean(0)
        sd[numeric] = raw[:,numeric].std(0).clip(1e-6)
    y = torch.tensor((raw-mu)/sd, dtype=torch.float32, device="cuda")
    rr = torch.as_tensor(np.where(numeric)[0], device="cuda")
    bb = torch.as_tensor(np.where(~numeric)[0], device="cuda")

    def by_index(idx):
        x = hidden21[idx]
        for layer in base.encoder.layer[21:]:
            x = layer(x, attention_mask=ext[idx])[0]
        x = base.encoder.emb_layer_norm_after(x)
        good = residue[idx]
        if multi:
            logits = attention(x).squeeze(-1).float()+cdr[idx].float()*math.log(2)
            weight = logits.masked_fill(~good, -torch.inf).softmax(-1)
        else:
            weight = good.float() / good.sum(-1, keepdim=True)
        return head((x.float()*weight.unsqueeze(-1)).sum(1)).float()

    rng = np.random.default_rng(seed+fold*1000)
    base.train()
    for _ in range(EPOCHS):
        order = rng.permutation(len(tr))
        for start in range(0,len(order),BATCH):
            batch = order[start:start+BATCH]
            optimizer.zero_grad(set_to_none=True)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                pred = by_index(tr[batch])
                loss = pred.new_tensor(0.)
                if len(rr):
                    loss = loss + torch.nn.functional.smooth_l1_loss(pred[:,rr], y[batch][:,rr])
                if len(bb):
                    loss = loss + torch.nn.functional.binary_cross_entropy_with_logits(pred[:,bb], y[batch][:,bb])
            loss.backward()
            optimizer.step()
    base.eval()
    predictions = []
    with torch.no_grad(), torch.autocast("cuda", dtype=torch.bfloat16):
        for start in range(0,len(te),BATCH):
            pred = by_index(te[start:start+BATCH])
            if len(bb):
                pred[:,bb] = pred[:,bb].sigmoid()
            predictions.extend(pred.cpu().tolist())
    output = np.array(predictions)*sd+mu
    if not np.isfinite(output).all():
        raise RuntimeError("Nonfinite clinical holdout output")
    return output, te, sum(par.numel() for par in params)


def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("model", choices=["B2","Ours"])
    args = parser.parse_args()
    if "5080" not in torch.cuda.get_device_name() or not torch.cuda.is_bf16_supported():
        raise RuntimeError("This experiment requires the declared RTX 5080 BF16 environment")
    torch.cuda.set_per_process_memory_fraction(min(1.,13_500_000_000/torch.cuda.get_device_properties(0).total_memory))
    torch.cuda.reset_peak_memory_stats()
    started = time.perf_counter()
    p = panel()
    cache = prepare(p)
    setup_seconds = time.perf_counter()-started
    fingerprint = sha(Path(__file__))+"-"+sha(Path(__file__).with_name("clinical_panel_data.py"))
    run_dir = TRAINING/".runs"/("clinical-"+args.model+"-"+fingerprint[:12]+"-"+fingerprint[-12:])
    seeds = SEEDS if args.model == "Ours" else (SEEDS[0],)
    partitions = [TASKS] if args.model=="Ours" else [[task] for task in TASKS]
    results, fit_times, parameter_counts = {}, [], set()
    reused = 0
    for fold in range(1,6):
        for seed in seeds:
            for j,tasks in enumerate(partitions):
                part = run_dir / f"fold{fold}_seed{seed}_task{j:02}.json"
                if not part.exists():
                    t0 = time.perf_counter()
                    values, held, count = fit(p, cache, args.model, fold, seed, tasks)
                    torch.cuda.synchronize()
                    write_json(part, dict(values=values.tolist(), values_sha256=hashlib.sha256(values.astype("<f8").tobytes()).hexdigest(),
                        held=held.tolist(), count=count,
                        seconds=time.perf_counter()-t0, seed=seed, fold=fold, tasks=tasks, fingerprint=fingerprint))
                else:
                    reused += 1
                saved = json.loads(part.read_text("utf-8"))
                if (saved["values_sha256"]!=hashlib.sha256(np.asarray(saved["values"],dtype="<f8").tobytes()).hexdigest() or
                    saved["fingerprint"]!=fingerprint or saved["fold"]!=fold or saved["seed"]!=seed or
                    saved["tasks"]!=[list(task) for task in tasks] or saved["held"]!=np.where(p["folds"]==fold)[0].tolist()):
                    raise ValueError("Stored numerical evidence does not match this fixed run")
                fit_times.append(saved["seconds"])
                parameter_counts.add(saved["count"])
                for i,line in zip(saved["held"],saved["values"],strict=True):
                    row = results.setdefault((i,seed),dict(record_sha256=p["ids"][i],fold=fold,seed=seed,
                                                           regression={},probability={}))
                    for (category,a), value in zip(tasks,line,strict=True):
                        row[category][a] = value
            print(f"{args.model} fold {fold} seed {seed} complete",flush=True)
            gc.collect()
    path = OUT/(args.model+"_oof.json")
    write_json(path, [results[k] for k in sorted(results)])
    write_json(OUT/(args.model+"_run.json"), dict(split_sha256=SPLIT_SHA, predictions_sha256=sha(path),
       esm_sha256=ESM_SHA, torch=torch.__version__, cuda=torch.version.cuda, gpu=torch.cuda.get_device_name(),
       peak_allocated_bytes=torch.cuda.max_memory_allocated(),peak_reserved_bytes=torch.cuda.max_memory_reserved(),
       setup_seconds=setup_seconds, summed_independent_fit_seconds=sum(fit_times),
       elapsed_seconds=time.perf_counter()-started, elapsed_basis="wall seconds in this invocation including setup",
       reused_fits=reused, seeds=seeds, independent_fits=len(fit_times),
       trainable_parameter_counts=sorted(parameter_counts), epochs=EPOCHS, batch_size=BATCH, optimizer="AdamW",
       lr=.0002, weight_decay=.01, script_sha256=fingerprint.split("-")[0], rank=16, alpha=32, dropout=.1,
       target_layers="21..32 inclusive (zero-based), Q/K/V, attention output, feedforward input/output"))


if __name__ == "__main__":
    main()
