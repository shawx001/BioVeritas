"""Verify the complete v2 benchmark, preserve the pilot, then switch the canonical report atomically."""
import os
import tempfile
from pathlib import Path
from train_qa_dpo_v2 import DEST, REPORT, main as verify_complete


def publish():
    if not REPORT.is_file():
        raise FileNotFoundError("Complete train_qa_dpo_v2.py first")
    verify_complete()
    canonical = DEST / "reports/qa_dpo_eval.json"
    legacy = canonical.with_name("qa_dpo_eval_v1.json")
    final = REPORT.read_bytes()
    if canonical.exists():
        old = canonical.read_bytes()
        if old == final:
            print("Canonical report already matches the verified v2 report.")
            return
        if not legacy.exists() or legacy.read_bytes() != old:
            raise ValueError("Canonical report has changed independently. Its bytes do not match the archived pilot.")
    with tempfile.NamedTemporaryFile(dir=canonical.parent, prefix=".qa-publish-", suffix=".tmp", delete=False) as handle:
        temp = Path(handle.name)
        handle.write(final)
        handle.flush()
        os.fsync(handle.fileno())
    try:
        os.replace(temp, canonical)
    finally:
        temp.unlink(missing_ok=True)
    print("Published verified benchmark at", canonical)


if __name__ == "__main__":
    publish()
