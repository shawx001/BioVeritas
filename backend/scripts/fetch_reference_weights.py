"""Download the fixed-reference model artifacts and verify each large file before use."""
import concurrent.futures
import hashlib
import os
from pathlib import Path
import subprocess
import sys

ESM = "facebook/esm2_t33_650M_UR50D/resolve/08e4846e537177426273712802403f7ba8261b6c"
BOLTZ = "boltz-community/boltz-1/resolve/7c1d83b779e4c65ecc37dfdf0c6b2788076f31e1"
FILES = [
    ("esm", ESM, "model.safetensors", "a08adabb949fa67ad3c14b509d04fd60368b35007b0095e3358f81200c4f4db0"),
    *(("esm", ESM, f, None) for f in ("config.json","vocab.txt","tokenizer_config.json","special_tokens_map.json")),
    ("boltz", BOLTZ, "boltz1_conf.ckpt", "fea245d912c570ec117b2277c2719f312a6fc109c07b6f6ef741690ee775c2f5"),
    ("boltz", BOLTZ, "ccd.pkl", "2d3b2f03a3c5665944adba51e33263511e51b21c9cd05d902f9c4b7c1e58d2f4"),
]

def fetch(entry):
    group, repo, filename, expected = entry
    output = Path(sys.argv[1]).resolve() / group / filename
    output.parent.mkdir(exist_ok=True, parents=True)
    part = output.with_suffix(output.suffix+".part")
    if not output.exists():
        subprocess.run(["curl.exe","--fail","--silent","--show-error","--location","--retry","2","--connect-timeout","15",
                        "--speed-time","45","--speed-limit","512","--continue-at","-","--output",str(part),
                        "https://huggingface.co/"+repo+"/"+filename+"?download=true"], check=True)
    path = output if output.exists() else part
    if expected:
        with path.open("rb") as handle:
            if hashlib.file_digest(handle,"sha256").hexdigest()!=expected:
                raise ValueError("Invalid checksum for "+filename)
    if path != output:
        os.replace(part,output)
    print(filename,output.stat().st_size,flush=True)

if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(fetch, FILES))
