"""Fetch and verify the official pinned Qwen2.5-7B-Instruct base for offline QA evaluation."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import shutil
import subprocess

ROOT=Path(__file__).resolve().parents[1]/".cache"/"qwen2.5-7b"
ROOT.mkdir(parents=True,exist_ok=True)
REV="a09a35458c702b33eeacc393d103063234e8bc28"
URL="https://huggingface.co/Qwen/Qwen2.5-7B-Instruct/resolve/"+REV+"/"
SMALL={"config.json":"0178295f88afc3c7f279ed284f961f8c1be00654","generation_config.json":"0eb3c536657dcd12626e09eca4b6198c0cbcde1e",
       "merges.txt":"20024bfe7c83998e9aeaf98a0cd6a2ce6306c2f0","model.safetensors.index.json":"14d037fdda5a1311dcc0275003a7a370d84114e6",
       "tokenizer.json":"443909a61d429dff23010e5bddd28ff530edda00","tokenizer_config.json":"07bfe0640cb5a0037f9322287fbfc682806cf672",
       "vocab.json":"4783fe10ac3adce15ac8f358ef5462739852c569"}
for name,digest in SMALL.items():
    path=ROOT/name
    data=path.read_bytes() if path.exists() else subprocess.check_output(["curl.exe","-fsSL","--retry","3",URL+name])
    if hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()!=digest:
        raise ValueError("Invalid metadata for "+name)
    if not path.exists(): path.write_bytes(data)

SHARDS=[
    (3945441440,"a1333e6293854747c481288ea83b348226af178dd565c49b6f9495ba1966aba7"),
    (3864726352,"f5d25a2772cb825164a2a2c0fb6d51a87e282abf21e4dd75bc5cfb3cd0ea6185"),
    (3864726424,"8efdec4c1bc12317ae1a38dc42b595ce777738a64deea3fcb8a0a91381bcdfd5"),
    (3556377672,"1a72d403cdf0c1ec3cb7f289f17b394a01e64394c2e9b3c0f94dbce3faf879bd"),
]
SOURCES=[]
for i,(size,digest) in enumerate(SHARDS,1):
    filename=f"model-{i:05d}-of-00004.safetensors"
    SOURCES.append((filename,URL+filename,size,digest))
CHUNK=24*1024*1024
def transfer(args):
    dest,url,start,end = args
    block = dest.with_name(dest.name+f".range-{start}")
    if block.exists() and block.stat().st_size == end-start+1:
        return block
    subprocess.run(["curl.exe","--fail","--silent","--show-error","--location","--retry","4","--retry-all-errors","--connect-timeout","25",
                    "--max-time","150","--range",f"{start}-{end}","-o",str(block),url+f"?public_range={start}"],check=True)
    if block.stat().st_size != end-start+1:
        raise RuntimeError("Unexpected range size "+str(block))
    return block

for filename,url,size,sha in SOURCES:
    dest = ROOT / filename
    dest.parent.mkdir(parents=True,exist_ok=True)
    if dest.exists():
        with dest.open("rb") as h:
            if hashlib.file_digest(h,"sha256").hexdigest() == sha:
                continue
        raise ValueError("Unexpected existing file: "+str(dest))
    args = [(dest,url,start,min(size,start+CHUNK)-1) for start in range(0,size,CHUNK)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as executor:
        blocks=[]
        for i,block in enumerate(executor.map(transfer,args),1):
            blocks.append(block)
            if i%30==0: print(filename,i,len(args),flush=True)
    temp=dest.with_name(dest.name+".assembled")
    with temp.open("wb") as out:
        for block in blocks:
            with block.open("rb") as src: shutil.copyfileobj(src,out,1024*1024)
    with temp.open("rb") as h:
        if hashlib.file_digest(h,"sha256").hexdigest()!=sha: raise ValueError("Checksum mismatch: "+filename)
    os.replace(temp,dest)
    for block in blocks: block.unlink()
    print("Verified",filename,size,flush=True)
