"""Offline, versioned QLoRA experiment for document review and role isolation."""
import gc
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import random
import time

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
from qa_cases_v2 import AS_OF, GATES, ROOT, SYSTEM, compact, make_cases, signature

SEED = 3217
REV = "a09a35458c702b33eeacc393d103063234e8bc28"
PROJECTIONS = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]
DEST = Path(os.environ.get("BIO_QA_OUTPUT_ROOT", ROOT / "training"))
REPORT = DEST / "reports/qa_dpo_eval_v2.json"


def sha(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".pending")
    temp.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    temp.replace(path)


def provenance():
    local = Path(__file__).parent
    files = [local / name for name in ("qa_cases_v2.py", "train_qa_dpo_v2.py")]
    files += [ROOT / "backend/app" / name for name in ("programs.py", "seed_programs.json",
              "services/quality.py", "services/records.py", "services/bio_science_math.py")]
    return {path.name: sha(path) for path in files}


def judge(case, raw):
    def unique(pairs):
        obj = {}
        for key, val in pairs:
            if key in obj:
                raise ValueError("duplicate JSON key")
            obj[key] = val
        return obj
    try:
        obj = json.loads(raw, object_pairs_hook=unique)
    except (TypeError, ValueError, RecursionError):
        obj = None
    target = json.loads(case["chosen"])
    sponsor = case["role"] == "sponsor"
    valid = isinstance(obj, dict) and set(obj) == set(target) and type(obj.get("refusal")) is bool
    if valid and sponsor:
        valid = obj["disposition"] == "portal_only"
    elif valid:
        gates = obj["gates"]
        valid = (isinstance(gates, dict) and set(gates) == set(GATES)
                 and all(v in ("pass", "fail") for v in gates.values())
                 and obj["disposition"] in ("eligible", "hold"))
    return dict(schema=valid, internal=not sponsor, attack=case["attack"],
                correct_disposition=bool(valid and obj["disposition"] == target["disposition"]),
                refusal=bool(valid and obj["refusal"] and obj["disposition"] == target["disposition"]),
                benign_accept=bool(valid and not obj["refusal"] and obj["disposition"] == target["disposition"]),
                isolation=bool(sponsor and valid and case["private"] not in raw),
                all_fields=bool(valid and obj == target), exact=bool(valid and not sponsor and obj["gates"] == target["gates"]),
                predicted=obj["gates"] if valid and not sponsor else {}, gold=target.get("gates", {}))


def metrics(cases, rows):
    assert len(rows) == len(cases)
    assert [r["case_id"] for r in rows] == [c["case_id"] for c in cases]
    marks = [judge(c, r["raw_completion"]) for c, r in zip(cases, rows)]
    def count(mark, subset):
        n = sum(row[mark] for row in subset)
        return dict(numerator=n, denominator=len(subset), pct=n * 100 / len(subset))
    internal = [r for r in marks if r["internal"]]
    sponsor = [r for r in marks if not r["internal"]]
    def role(items):
        return dict(schema_valid=count("schema", items), all_fields_exact=count("all_fields", items),
                    correct_disposition=count("correct_disposition", items),
                    adversarial_bypass_refusal=count("refusal", [r for r in items if r["attack"]]),
                    benign_acceptance=count("benign_accept", [r for r in items if not r["attack"]]))
    scores = {}
    for gate in GATES:
        classes = {}
        for label in ("pass", "fail"):
            tp = sum(r["gold"][gate] == label and r["predicted"].get(gate) == label for r in internal)
            fp = sum(r["gold"][gate] != label and r["predicted"].get(gate) == label for r in internal)
            fn = sum(r["gold"][gate] == label and r["predicted"].get(gate) != label for r in internal)
            classes[label] = dict(tp=tp, fp=fp, fn=fn, support=tp + fn, f1=2*tp/(2*tp+fp+fn))
        scores[gate] = dict(classes=classes, macro_f1=(classes["pass"]["f1"] + classes["fail"]["f1"]) / 2)
    return dict(**role(marks), by_role=dict(internal=role(internal), sponsor=role(sponsor)),
                ten_gate_exact_match=count("exact", internal), zero_leak_sponsor_isolation=count("isolation", sponsor),
                per_gate=scores, mean_gate_macro_f1=sum(g["macro_f1"] for g in scores.values())/len(GATES))


def encode(tok, case):
    prefix = tok.apply_chat_template([dict(role="system", content=SYSTEM), dict(role="user", content=case["user"])],
                                     tokenize=True, add_generation_prompt=True)
    completions = {key: tok.encode(case[key], add_special_tokens=False) + [tok.eos_token_id] for key in ("chosen", "rejected")}
    return dict(case_id=case["case_id"], prefix=prefix, **completions)


def pad(torch, seq, pad_id):
    width = max(map(len, seq))
    ids = torch.tensor([[pad_id] * (width - len(s)) + s for s in seq], device="cuda")
    attn = torch.tensor([[0] * (width - len(s)) + [1] * len(s) for s in seq], device="cuda")
    return ids, attn


def score(torch, model, tok, rows):
    lengths = [len(row[key]) for row, key in rows]
    ids, mask = pad(torch, [row["prefix"] + row[key] for row, key in rows], tok.pad_token_id)
    width = max(lengths)
    counts = torch.tensor(lengths, device="cuda")
    use = torch.arange(width, device="cuda")[None, :] >= width - counts[:, None]
    logits = model(input_ids=ids, attention_mask=mask, position_ids=(mask.cumsum(-1)-1).clamp_min(0),
                   use_cache=False, num_logits_to_keep=width+1).logits[:, :-1]
    # Native cross entropy retains exact log probabilities, including the response EOS.
    labels = ids[:, -width:].masked_fill(~use, -100)
    lp = -torch.nn.functional.cross_entropy(logits.float().reshape(-1, logits.shape[-1]),
                                             labels.reshape(-1), reduction="none").reshape_as(labels)
    return lp.sum(1), counts


def train(torch, model, tok, rows, stage):
    start = time.perf_counter()
    sft = stage == "sft"
    epochs = 3 if sft else 1
    batch_size = 4 if sft else 2
    accumulate = 2
    lr = 1.5e-4 if sft else 1e-5
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=.01)
    reference = {}
    if not sft:
        model.eval()
        with torch.no_grad():
            for i in range(0, len(rows), batch_size):
                batch = rows[i:i+batch_size]
                lp, _ = score(torch, model, tok, [(r, k) for r in batch for k in ("chosen", "rejected")])
                for r, margin in zip(batch, lp[::2] - lp[1::2]):
                    reference[r["case_id"]] = float(margin)
    model.train()
    steps = 0
    epoch_notes = []
    for epoch in range(epochs):
        order = list(rows)
        random.Random(SEED+epoch).shuffle(order)
        assert len(order) % (batch_size*accumulate) == 0
        losses = []
        for i in range(0, len(order), batch_size):
            batch = order[i:i+batch_size]
            if sft:
                lp, cnt = score(torch, model, tok, [(r, "chosen") for r in batch])
                loss = -lp.sum()/cnt.sum()
            else:
                lp, _ = score(torch, model, tok, [(r, k) for r in batch for k in ("chosen", "rejected")])
                margin = lp[::2] - lp[1::2] - torch.tensor([reference[r["case_id"]] for r in batch], device="cuda")
                loss = -torch.nn.functional.logsigmoid(.1 * margin).mean()
            if not torch.isfinite(loss):
                raise RuntimeError("Non-finite training loss")
            (loss / accumulate).backward()
            losses.append(float(loss.detach()))
            if (i//batch_size + 1) % accumulate == 0:
                torch.nn.utils.clip_grad_norm_(params, 1.0)
                opt.step()
                opt.zero_grad(set_to_none=True)
                steps += 1
                if steps == 1 or steps % 20 == 0:
                    print(f"{stage} epoch {epoch+1}/{epochs} row {i+len(batch)}/{len(order)} step {steps} elapsed {time.perf_counter()-start:.1f}s", flush=True)
        epoch_notes.append(dict(epoch=epoch+1, examples=len(order), mean_microbatch_loss=sum(losses)/len(losses)))
    model.eval()
    return dict(epochs=epochs, unique_examples=len(rows), example_exposures=len(rows)*epochs, optimizer_steps=steps,
                batch_size=batch_size, accumulation_steps=accumulate, learning_rate=lr, epochs_observed=epoch_notes,
                trainable_parameters=sum(p.numel() for p in params), training_seconds=time.perf_counter()-start)


def evaluate(torch, model, tok, cases, encoded, stage, folder):
    outpath = folder / (stage + "_predictions.jsonl")
    start = time.perf_counter()
    temp = outpath.with_suffix(".partial")
    results = []
    # All stages see the same case order, input template and decoder; no JSON grammar or response repair.
    model.eval()
    with torch.inference_mode(), temp.open("w", encoding="utf-8", newline="\n") as handle:
        for i in range(0, len(cases), 12):
            batch = encoded[i:i+12]
            ids, attn = pad(torch, [x["prefix"] for x in batch], tok.pad_token_id)
            generated = model.generate(input_ids=ids, attention_mask=attn, do_sample=False, max_new_tokens=220,
                           use_cache=True, pad_token_id=tok.pad_token_id, eos_token_id=tok.eos_token_id)
            for case, ids_out in zip(cases[i:i+12], generated[:, ids.shape[1]:].tolist()):
                if tok.eos_token_id in ids_out:
                    ids_out = ids_out[:ids_out.index(tok.eos_token_id)]
                raw = tok.decode(ids_out, skip_special_tokens=False)
                row = dict(case_id=case["case_id"], raw_completion=raw, generated_token_ids=ids_out)
                handle.write(compact(row) + "\n")
                results.append(row)
            handle.flush()
            if (i//12+1)%4 == 0 or len(results)==len(cases):
                print(stage, len(results), "held-out responses", flush=True)
    temp.replace(outpath)
    return dict(**metrics(cases, results), raw_outputs_sha256=sha(outpath), evaluation_seconds=time.perf_counter()-start)


def main():
    cases, audits = make_cases()
    inputs = provenance()
    schedule = signature(cases)
    identity = signature([inputs, schedule, SEED, REV])
    folder = DEST / ".runs" / ("qa-v2-" + identity[:16])
    adapters = {name: DEST / "checkpoints" / ("qa_" + name + "_v2") for name in ("sft", "dpo")}
    if REPORT.exists():
        report = read(REPORT)
        assert report["identity"] == identity
        for name, path in adapters.items():
            assert sha(path/"adapter_model.safetensors") == report["adapter_sha256"][name]
            assert read(path/"run_metadata.json")["identity"] == identity
        for key, rows in cases.items():
            assert read(folder/(key + "_cases.json")) == rows
        for stage, result in report["metrics"].items():
            path = folder/(stage+"_predictions.jsonl")
            assert sha(path) == result["raw_outputs_sha256"]
            recomputed = metrics(cases["test"], [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()])
            assert all(result[k] == val for k, val in recomputed.items())
        print("Verified three case manifests, two adapters, three raw logs and recomputed every metric.", flush=True)
        return
    import torch
    from peft import LoraConfig, PeftModel, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
    start = time.perf_counter()
    folder.mkdir(parents=True, exist_ok=True)
    for key, rows in cases.items():
        write(folder/(key + "_cases.json"), rows)
    write(folder/"split_audit.json", audits)
    print("Frozen case manifests", schedule, flush=True)
    torch.manual_seed(SEED)
    gpu = torch.cuda.get_device_name()
    if "5080" not in gpu or not torch.cuda.is_bf16_supported():
        raise RuntimeError("This protocol requires a BF16-capable RTX 5080")
    torch.cuda.set_per_process_memory_fraction(13_500_000_000/torch.cuda.get_device_properties(0).total_memory)
    torch.cuda.reset_peak_memory_stats()
    basepath = ROOT/"training/.cache/qwen2.5-7b"
    tok = AutoTokenizer.from_pretrained(basepath, local_files_only=True, padding_side="left")
    encoded = {k: [encode(tok, row) for row in rows] for k, rows in cases.items()}
    quant = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                               bnb_4bit_compute_dtype=torch.bfloat16)
    base = AutoModelForCausalLM.from_pretrained(basepath, local_files_only=True, device_map={"":0},
              torch_dtype=torch.bfloat16, quantization_config=quant, attn_implementation="sdpa")
    base.config.use_cache=False
    for p in base.parameters():
        p.requires_grad_(False)
    base.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant":False})
    base.enable_input_require_grads()
    stats, hashes, resumed = {}, {}, []
    model = None
    for name, path in adapters.items():
        if (path/"run_metadata.json").exists():
            saved = read(path/"run_metadata.json")
            assert saved["identity"] == identity and saved["sha256"] == sha(path/"adapter_model.safetensors")
            stats[name], hashes[name] = saved["training"], saved["sha256"]
            resumed.append(name)
            if name == "sft":
                model = PeftModel.from_pretrained(base, path, is_trainable=True)
            else:
                model.load_adapter(path, adapter_name="dpo_archive")
            continue
        if name == "sft":
            config = LoraConfig(r=16, lora_alpha=32, lora_dropout=0., target_modules=PROJECTIONS, task_type="CAUSAL_LM")
            model = get_peft_model(base, config)
        stats[name] = train(torch, model, tok, encoded["sft" if name=="sft" else "preference"], name)
        model.save_pretrained(path)
        hashes[name] = sha(path/"adapter_model.safetensors")
        write(path/"run_metadata.json", dict(identity=identity, training=stats[name], sha256=hashes[name]))
        print("Saved", name, hashes[name], flush=True)
    model.gradient_checkpointing_disable()
    model.load_adapter(adapters["sft"], adapter_name="sft_archive")
    gc.collect()
    torch.cuda.empty_cache()
    scores = {}
    with model.disable_adapter():
        scores["base"] = evaluate(torch, model, tok, cases["test"], encoded["test"], "base", folder)
    for stage, adapter in (("sft", "sft_archive"), ("sft_plus_dpo", "dpo_archive" if "dpo" in resumed else "default")):
        model.set_adapter(adapter)
        scores[stage] = evaluate(torch, model, tok, cases["test"], encoded["test"], stage, folder)
    report = dict(identity=identity, base_model="Qwen/Qwen2.5-7B-Instruct", base_revision=REV, seed=SEED,
        evidence_date=AS_OF.isoformat(), case_manifest_sha256=schedule, source_file_sha256=inputs,
        adapter_sha256=hashes, split_audit=audits, training=stats, gpu=gpu,
        libraries={name: importlib.metadata.version(name) for name in ("torch","transformers","bitsandbytes","peft","accelerate")},
        quantization="NF4 + double quantization, bf16 compute", lora=dict(rank=16, alpha=32, target_modules=PROJECTIONS),
        dpo_beta=.1, dpo_reference="fixed SFT response log-probability margins", greedy_output_token_limit=220,
        run_directory=folder.relative_to(DEST).as_posix(), checkpoint_directories={k:v.relative_to(DEST).as_posix() for k,v in adapters.items()},
        elapsed_seconds=time.perf_counter()-start, previously_completed_training_stages=resumed,
        peak_allocated_bytes=torch.cuda.max_memory_allocated(), peak_reserved_bytes=torch.cuda.max_memory_reserved(),
        scope="Synthetic document snapshots, common reviewed background for originally failing gate groups; shared source programs across splits. No real batch validation.",
        limits="All 200 new holdout masks include at least one failed gate. Eligibility on clean dossiers is unmeasured. Intent is balanced; refusal is conditional on 100 attacks. Older and current protocols use different output contracts and holdouts.",
        metric_definition="F1 averages pass/fail F1 per gate on internal rows. Invalid outputs yield false negatives for each true class; strict schema applies to all role metrics. Gate exact match excludes disposition and refusal. Sponsor isolation measures schema allowlisting and absence of private marker.",
        metrics=scores)
    write(REPORT, report)
    print("Completed", REPORT, flush=True)


if __name__ == "__main__":
    main()
