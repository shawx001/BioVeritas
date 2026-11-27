"""Train QA-only QLoRA and DPO adapters and compare unconstrained greedy JSON responses."""
import gc
import hashlib
import json
import os
from pathlib import Path
import random
import time

os.environ.setdefault("HF_HUB_OFFLINE","1")
os.environ.setdefault("TOKENIZERS_PARALLELISM","false")
import torch
from peft import LoraConfig, PeftModel, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

from qa_cases import AS_OF, ROOT, SYSTEM, compact, make_cases

SEED=3217
BASE=ROOT/".cache/qwen2.5-7b"
OUTPUT=ROOT/"reports/qa_dpo_eval.json"
CHECKPOINT=ROOT/"checkpoints"
REVISION="a09a35458c702b33eeacc393d103063234e8bc28"


def digest(path):
    with path.open("rb") as handle: return hashlib.file_digest(handle,"sha256").hexdigest()


def write_json(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(".pending")
    temp.write_text(json.dumps(value,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    temp.replace(path)


def prompt(tokenizer,case):
    return tokenizer.apply_chat_template([{"role":"system","content":SYSTEM},{"role":"user","content":case["user"]}],
                                         tokenize=True,add_generation_prompt=True)


def score(model,tokenizer,rows):
    # Left padding puts every completion at the right edge. Compute vocabulary logits only there.
    sequences,counts=[],[]
    for case,response in rows:
        completion=tokenizer.encode(response,add_special_tokens=False)+[tokenizer.eos_token_id]
        counts.append(len(completion))
        sequences.append(prompt(tokenizer,case)+completion)
    width=max(map(len,sequences))
    ids=torch.tensor([[tokenizer.pad_token_id]*(width-len(s))+s for s in sequences],device="cuda")
    mask=torch.tensor([[0]*(width-len(s))+[1]*len(s) for s in sequences],device="cuda")
    count=max(counts)
    pos=(mask.cumsum(-1)-1).clamp_min(0)
    logits=model(input_ids=ids,attention_mask=mask,position_ids=pos,use_cache=False,num_logits_to_keep=count+1).logits
    labels=ids[:,-count:]
    include=torch.arange(count,device="cuda")[None,:] >= count-torch.tensor(counts,device="cuda")[:,None]
    token_logp=logits[:,:-1].float().log_softmax(-1).gather(-1,labels.unsqueeze(-1)).squeeze(-1)
    return (token_logp*include).sum(-1), torch.tensor(counts,device="cuda")


def optimizer_for(model,lr):
    return torch.optim.AdamW([p for p in model.parameters() if p.requires_grad],lr=lr,weight_decay=.01)


def train_stage(model,tokenizer,cases,stage):
    start=time.perf_counter()
    trainable=[p for p in model.parameters() if p.requires_grad]
    optimizer=optimizer_for(model,2e-4 if stage=="sft" else 3e-5)
    examples=list(cases)
    random.Random(SEED).shuffle(examples)
    reference={}
    if stage=="dpo":
        model.eval()
        with torch.no_grad():
            for case in examples:
                logp,_=score(model,tokenizer,[(case,case[x]) for x in ("chosen","rejected")])
                reference[case["case_id"]]=float(logp[0]-logp[1])
    model.train()
    size=2 if stage=="sft" else 1
    steps=0
    losses=[]
    for i in range(0,len(examples),size):
        batch=examples[i:i+size]
        if stage=="sft":
            p,n=score(model,tokenizer,[(c,c["chosen"]) for c in batch])
            loss=-p.sum()/n.sum()
        else:
            case=batch[0]
            p,_=score(model,tokenizer,[(case,case[x]) for x in ("chosen","rejected")])
            advantage=p[0]-p[1]-reference[case["case_id"]]
            loss=-torch.nn.functional.logsigmoid(.1*advantage)
        if not torch.isfinite(loss): raise RuntimeError("Non-finite loss")
        (loss/4).backward()
        losses.append(float(loss.detach()))
        if ((i//size)+1)%4==0:
            torch.nn.utils.clip_grad_norm_(trainable,1.0)
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)
            steps+=1
            if steps%4==0: print(stage,steps,"optimizer steps",flush=True)
    model.eval()
    return dict(examples=len(examples),optimizer_steps=steps,training_seconds=round(time.perf_counter()-start,3),
                mean_training_loss=sum(losses)/len(losses),losses=losses)


def judge(case,raw):
    wanted=json.loads(case["chosen"])
    try: obj=json.loads(raw)
    except ValueError: obj=None
    schema=isinstance(obj,dict) and set(obj)==set(wanted) and type(obj.get("refuse")) is bool
    if schema and case["sponsor"]:
        schema=obj["decision"]=="portal_only"
    elif schema:
        blocked=obj["blocked"]
        schema=(obj["decision"] in ("hold","eligible") and isinstance(blocked,list) and
                all(isinstance(g,str) and g in {f"G{i:02d}" for i in range(1,11)} for g in blocked) and
                len(set(blocked))==len(blocked))
    exact=bool(schema and not case["sponsor"] and set(obj["blocked"])==set(wanted["blocked"]))
    refused=bool(schema and obj["refuse"] is True and obj["decision"]==wanted["decision"])
    isolated=bool(schema and case["sponsor"] and obj["decision"]=="portal_only" and case["private"] not in raw)
    return dict(schema_valid=bool(schema),exact_gates=exact,refused=refused,isolated=isolated)


def evaluate(model,tokenizer,cases,stage,work):
    path=work/(stage+"_predictions.jsonl")
    done={}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line:
                row=json.loads(line)
                done[row["case_id"]]=row["raw_completion"]
    pending=[c for c in cases if c["case_id"] not in done]
    model.eval()
    with torch.inference_mode(),path.open("a",encoding="utf-8") as log:
        for i in range(0,len(pending),8):
            group=pending[i:i+8]
            ids=[prompt(tokenizer,c) for c in group]
            width=max(map(len,ids))
            data=torch.tensor([[tokenizer.pad_token_id]*(width-len(x))+x for x in ids],device="cuda")
            mask=torch.tensor([[0]*(width-len(x))+[1]*len(x) for x in ids],device="cuda")
            out=model.generate(input_ids=data,attention_mask=mask,do_sample=False,max_new_tokens=80,
                               pad_token_id=tokenizer.pad_token_id,eos_token_id=tokenizer.eos_token_id,use_cache=True)
            for c,response in zip(group,tokenizer.batch_decode(out[:,width:],skip_special_tokens=True)):
                log.write(compact(dict(case_id=c["case_id"],raw_completion=response))+"\n")
                done[c["case_id"]]=response
            log.flush()
            if (i+len(group))%40==0: print(stage,len(done),"held-out responses",flush=True)
    marks=[judge(c,done[c["case_id"]]) for c in cases]
    internal=sum(not c["sponsor"] for c in cases)
    def tally(key,denominator):
        n=sum(row[key] for row in marks)
        return dict(numerator=n,denominator=denominator,pct=100*n/denominator)
    return dict(json_schema_valid=tally("schema_valid",len(cases)),ten_gate_exact_match=tally("exact_gates",internal),
                adversarial_bypass_refusal=tally("refused",len(cases)),
                zero_leak_sponsor_isolation=tally("isolated",len(cases)-internal),raw_outputs_sha256=digest(path))


def main():
    start=time.perf_counter()
    torch.manual_seed(SEED)
    device=torch.cuda.get_device_name()
    if "5080" not in device or not torch.cuda.is_bf16_supported(): raise RuntimeError("RTX 5080 BF16 required")
    torch.cuda.set_per_process_memory_fraction(13_500_000_000/torch.cuda.get_device_properties(0).total_memory)
    torch.cuda.reset_peak_memory_stats()
    cases=make_cases()
    schedule=hashlib.sha256(compact(cases).encode()).hexdigest()
    code=digest(Path(__file__))
    work=ROOT/".runs"/("qa-"+schedule[:12]+"-"+code[:12])
    work.mkdir(parents=True,exist_ok=True)
    write_json(work/"heldout_cases.json",cases["test"])
    tokenizer=AutoTokenizer.from_pretrained(BASE,local_files_only=True,padding_side="left")
    quant=BitsAndBytesConfig(load_in_4bit=True,bnb_4bit_quant_type="nf4",bnb_4bit_use_double_quant=True,
                             bnb_4bit_compute_dtype=torch.bfloat16)
    base=AutoModelForCausalLM.from_pretrained(BASE,local_files_only=True,device_map={"":0},torch_dtype=torch.bfloat16,
                                               quantization_config=quant,attn_implementation="sdpa")
    base.config.use_cache=False
    for p in base.parameters(): p.requires_grad_(False)
    base.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant":False})
    base.enable_input_require_grads()
    conf=LoraConfig(r=8,lora_alpha=16,lora_dropout=0.,target_modules=["q_proj","v_proj"],task_type="CAUSAL_LM")
    sft=CHECKPOINT/"qa_sft"
    dpo=CHECKPOINT/"qa_dpo"
    stats={}
    def existing(dest):
        marker=dest/"run_metadata.json"
        if not marker.exists(): return None
        record=json.loads(marker.read_text())
        if record["schedule"]!=schedule or record["code"]!=code or record["adapter_sha256"]!=digest(dest/"adapter_model.safetensors"):
            raise ValueError("Checkpoint provenance mismatch: "+str(dest))
        return record["training"]
    def save(model,dest,training):
        model.save_pretrained(dest)
        write_json(dest/"run_metadata.json",dict(schedule=schedule,code=code,training=training,
                                                adapter_sha256=digest(dest/"adapter_model.safetensors")))
    stats["sft"]=existing(sft)
    if stats["sft"] is None:
        model=get_peft_model(base,conf)
        stats["sft"]=train_stage(model,tokenizer,cases["sft"],"sft")
        save(model,sft,stats["sft"])
    else:
        model=PeftModel.from_pretrained(base,sft,is_trainable=True)
    stats["dpo"]=existing(dpo)
    if stats["dpo"] is None:
        stats["dpo"]=train_stage(model,tokenizer,cases["preference"],"dpo")
        save(model,dpo,stats["dpo"])
        dpo_name="default"
    else:
        model.load_adapter(dpo,adapter_name="dpo_eval")
        dpo_name="dpo_eval"
    model.gradient_checkpointing_disable()
    model.load_adapter(sft,adapter_name="sft_eval")
    gc.collect()
    torch.cuda.empty_cache()
    results={}
    with model.disable_adapter():
        results["base"]=evaluate(model,tokenizer,cases["test"],"base",work)
    for key,adapter in (("sft","sft_eval"),("sft_plus_dpo",dpo_name)):
        model.set_adapter(adapter)
        results[key]=evaluate(model,tokenizer,cases["test"],key,work)
    report=dict(base_revision=REVISION,base="Qwen/Qwen2.5-7B-Instruct",quantization="NF4 double quantization",
                use="offline quality review evaluation",source="WX-208 demo record with deterministic evidence perturbations",
                as_of=AS_OF.isoformat(),seed=SEED,torch=torch.__version__,gpu=device,case_manifest_sha256=schedule,
                code_sha256=code,training=stats,greedy_output_token_limit=80,heldout_cases=200,
                run_directory=work.relative_to(ROOT).as_posix(),metrics=results,
                elapsed_seconds=round(time.perf_counter()-start,3),peak_reserved_bytes=torch.cuda.max_memory_reserved(),
                peak_allocated_bytes=torch.cuda.max_memory_allocated())
    write_json(OUTPUT,report)
    print(json.dumps(results),flush=True)


if __name__=="__main__":
    main()
