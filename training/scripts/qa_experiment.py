"""Compatibility entry for the archived pilot. Its original code is retained for hash verification."""
from pilot_source import qa_experiment as pilot

pilot.OUTPUT = pilot.ROOT / "reports/qa_dpo_eval_v1.json"


def __getattr__(name):
    return getattr(pilot, name)


if __name__ == "__main__":
    from train_qa_dpo import run
    run()
