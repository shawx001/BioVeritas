import pytest

from app.services.gpu_bio_models import reference_check


def test_default_mode_has_no_claim_of_folding(monkeypatch):
    monkeypatch.delenv("BIO_AI_MODE", raising=False)
    result = reference_check()
    assert result["model_backend"] == "deterministic_proxy"
    assert result["iptm_is_real_folding"] is False and result["iptm"] is None
    assert result["reference"]["pdb_id"] == "3I40"
    assert result["hardware"]["status"] == "not_requested"


def test_bad_mode_cannot_enable_verified_result(monkeypatch):
    monkeypatch.setenv("BIO_AI_MODE", "misspelled")
    result = reference_check()
    assert result["hardware"]["status"] == "invalid_mode"
    assert result["iptm_is_real_folding"] is False
    with pytest.raises(TypeError):
        reference_check(sequence="other")


def test_unavailable_driver_returns_honest_fallback(monkeypatch):
    from app.services import gpu_bio_models

    monkeypatch.setenv("BIO_AI_MODE", "rtx5080")

    def absent():
        raise OSError("driver unavailable")

    monkeypatch.setattr(gpu_bio_models, "_cuda_smoke", absent)
    result = reference_check()
    assert result["hardware"]["status"] == "unavailable"
    assert result["iptm"] is None and result["iptm_is_real_folding"] is False


def test_modified_reference_cannot_be_reported_as_verified(tmp_path, monkeypatch):
    monkeypatch.setenv("BIO_REFERENCE_DIR", str(tmp_path))
    monkeypatch.setenv("BIO_AI_MODE", "proxy")
    (tmp_path / "3I40.cif").write_bytes(b"unverified bytes")
    result = reference_check()
    assert result["reference"]["status"] == "checksum_mismatch"
    assert result["reference"]["actual_sha256"] != result["reference"]["expected_sha256"]
    assert result["iptm"] is None


def test_reference_inference_in_proxy_mode(monkeypatch):
    from app.services.gpu_bio_models import fixed_inference
    monkeypatch.delenv("BIO_AI_MODE",raising=False)
    code, result = fixed_inference()
    assert code == 200 and result["fold_status"] == "not_requested"
    assert result["iptm"] is None and result["iptm_is_real_folding"] is False


def test_last_run_requires_matching_prediction_artifacts(tmp_path):
    import hashlib
    import json
    from app.services.gpu_bio_models import latest_reference

    run = tmp_path/"insulin-test"
    outputs = run/"boltz_results_insulin_3i40"/"predictions"/"insulin_3i40"
    outputs.mkdir(parents=True)
    sample=b"unit-test fixture"
    structure = outputs/"insulin_3i40_model_0.cif"
    structure.write_bytes(sample)
    conf=outputs/"confidence_insulin_3i40_model_0.json"
    conf.write_text(json.dumps({"iptm":0.5}))
    report={"reference":"3I40","iptm_is_real_folding":True,"iptm":0.5,
            "boltz1":{"structure_sha256":hashlib.sha256(sample).hexdigest()}}
    (run/"reference_report.json").write_text(json.dumps(report))
    assert latest_reference(tmp_path)==report
    structure.write_bytes(b"changed")
    assert latest_reference(tmp_path) is None

