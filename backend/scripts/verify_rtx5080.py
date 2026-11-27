"""Exercise a CUDA BF16 kernel; emit JSON including folding and reference status."""

import json
import os
import sys
import subprocess
from pathlib import Path

backend = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(backend))
from app.services.gpu_bio_models import reference_check


def main():
    if sys.argv[1:] == ["--models"]:
        interpreter = backend.parent/".gpu-reference"/"Scripts"/"python.exe"
        if not interpreter.is_file():
            print("Missing dedicated GPU environment",file=sys.stderr)
            return 1
        return subprocess.call([str(interpreter),str(backend/"scripts"/"run_fixed_reference.py")],cwd=backend)
    if sys.argv[1:]:
        raise SystemExit("Use --models to run the fixed-reference model workflow.")
    os.environ["BIO_AI_MODE"] = "rtx5080"
    os.environ.setdefault("BIO_REFERENCE_DIR", str(backend / ".diagnostics"))
    result = reference_check()
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return int(result["hardware"]["status"] != "passed"
               or result["reference"]["status"] in ("checksum_mismatch", "unreadable"))


if __name__ == "__main__":
    raise SystemExit(main())
