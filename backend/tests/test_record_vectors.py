"""HTTP regression vectors for the seeded WX-409 quality dossier."""
import re

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


BASE = "/api/v3/programs/WX-409"
ACTORS = {"scientist": "dr.chen.rd", "production": "op.zhao.mfg", "qc": "qc.sun.lims",
          "qa": "qp.lin.wei", "validation": "val.xu.csv"}
SIGNATURE = {"verifier_name": "op.wang.chk", "rationale": "Recorded instrument result"}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(f"sqlite:///{(tmp_path / 'vector.db').as_posix()}")) as http:
        yield http


def headers(role):
    return {"X-Actor-Name": ACTORS[role], "X-Actor-Role": role}


def record(client, method, path, data, role, expected=200):
    response = client.request(method, f"{BASE}/{path}", json=data, headers=headers(role))
    body = response.json()
    assert response.status_code == expected, body.get("message", body.get("detail"))
    assert body["status"] == expected and body["ok"] == (expected < 400)
    return body


def read(client, path=""):
    response = client.get(BASE + path, headers=headers("qa"))
    assert response.status_code == 200
    return response.json()


def gate(client, code):
    return next(row["passed"] for row in read(client, "/release-gates") if row["code"] == code)


def test_tc02_record_lock_rejects_existing_flagged_specimen(client):
    before = read(client)
    denial = record(client, "POST", "discovery/lock", {"variant_id":"WX-409-v3","rationale":"Reference check"},
                    "scientist",409)
    assert "NAS" in denial["message"] and read(client)["version"] == before["version"]


def test_tc04_rejects_inconsistent_control_range_without_updating(client):
    before = read(client)
    record(client, "PATCH", "cmc/qbd/qbd-1", dict(nor_min=3.35, nor_max=3.6, par_min=3.3, par_max=3.5),
           "scientist", 422)
    assert read(client)["version"] == before["version"]


def test_tc03_existing_reference_locks_update_pending_concentration(client):
    # TC-03 downstream subcase. These are the two reviewed seed records, not the W2A edit.
    for variant_id, coefficient, expected_conc in [("WX-409-v2", 1.435, 51.99), ("WX-409-v1", 1.433, 52.06)]:
        saved = record(client, "POST", "discovery/lock", {"variant_id": variant_id}, "scientist")["program"]
        assert saved["discovery"]["locked_e01_percent"] == coefficient
        row = next(step for step in read(client)["manufacturing"]["steps"] if step["step_id"] == "ebr-4")
        assert (row["a280_reading"], row["dilution_factor"], row["computed_conc_mg_ml"]) == (.746, 100, expected_conc)
        assert row["status"] == "pending" and row["verifier_name"] is None


def test_reference_lock_preserves_signed_measurement(client):
    record(client, "POST", "manufacturing/steps/ebr-4",
           {**SIGNATURE, "a280_reading": .746, "dilution_factor": 100, "filter_bubble_point_mbar": 3680},
           "production")
    def measurement():
        return next(step for step in read(client)["manufacturing"]["steps"] if step["step_id"] == "ebr-4")
    before = measurement()
    assert before["status"] == "completed" and before["verifier_name"] == SIGNATURE["verifier_name"]
    record(client, "POST", "discovery/lock", {"variant_id": "WX-409-v1"}, "scientist")
    assert measurement() == before


def test_tc19_original_distributions_match_typescript(client):
    # Values obtained by evaluating both original TypeScript functions at all four TC-19 inputs.
    url = BASE + "/discovery/fto-codon"
    before = read(client)["version"]
    response = client.post(url, json={"operation": "modality_distribution"}, headers=headers("scientist"))
    assert response.status_code == 200
    result = response.json()["modality_distribution"]
    assert result["pairing"] == {
        "baseline": {"correct_heterodimer_pct": 12.5, "homodimer_pct": 50, "lc_mispair_pct": 37.5},
        "kih_charge_pair": {"correct_heterodimer_pct": 90.7, "homodimer_pct": 4, "lc_mispair_pct": 5.3},
    }
    for mode, bins, high, mean in [
        ("stochastic_cys", [6.3, 25, 37.5, 25, 6.3], 31.3, 4),
        ("site_specific", [.4, 6.8, 89.2, 3.2, .4], 3.6, 3.93),
    ]:
        assert result["dar"][mode] == {
            "target_dar": 4, "unconjugated_dar0_pct": bins[0], "high_dar_ge6_pct": high,
            "effective_dar_mean": mean, "species": [{"dar": i * 2, "pct": v} for i, v in enumerate(bins)],
        }
    assert read(client)["version"] == before


def test_modality_report_access_and_request_scope(client):
    url = BASE + "/discovery/fto-codon"
    data = {"operation": "modality_distribution"}
    for hdrs in ({}, headers("production"), {"X-Actor-Role": "sponsor", "X-Actor-Name": "sponsor.aurelia"}):
        assert client.post(url, json=data, headers=hdrs).status_code == 403
    assert client.post(url, json={}, headers=headers("scientist")).status_code == 501
    assert client.post(url, json={**data, "target_dar": 5}, headers=headers("scientist")).status_code == 422
    assert client.post(url.replace("WX-409", "UNKNOWN"), json=data, headers=headers("scientist")).status_code == 404


def test_tc05_unqualified_method_blocks_transfer(client):
    updated = record(client, "PATCH", "cmc/methods/MTH-SEC", {"linearity_r2": .975}, "scientist")["program"]
    method = next(r for r in updated["cmc"]["method_qualifications"] if r["method_id"] == "MTH-SEC")
    assert method["qualified"] is False and method["linearity_r2"] == .975
    record(client, "POST", "cmc/tech-transfer", {}, "scientist", 409)
    assert read(client)["cmc"]["tech_transfer_frozen"] is False


def test_tc06_reconciles_recorded_batch_quantities(client):
    # Independent values from the original TypeScript computeMassBalance using WX-409.
    for scale, quantities in [(500, (2.70, 2, 10382)), (2000, (10.80, 5, 41528))]:
        cmc = record(client, "PATCH", "cmc/mass-balance", {"scale_l": scale}, "scientist")["program"]["cmc"]
        balance = cmc["mass_balance_result"]
        assert (balance["net_ds_kg"], balance["proa_cycles"], balance["theoretical_vials"]) == quantities


@pytest.mark.parametrize("change", [{"qa_status": "Quarantined"}, {"actual_kg": 25.45}],
                         ids=["TC-07-quarantine", "TC-08-weighing"])
def test_material_breach_prevents_verification(client, change):
    record(client, "PATCH", "manufacturing/bom/bom-3",
           {**change, "verify": True, "verifier_name": "op.wang.chk"}, "production", 409)
    row = next(r for r in read(client)["manufacturing"]["bom_materials"] if r["item_id"] == "bom-3")
    assert row["dispensed_verified"] is False and row["verifier_name"] is None
    assert all(row[key] == value for key, value in change.items())


@pytest.mark.parametrize("step,reading", [
    ("ebr-2", {"numeric_reading": 3.55}),
    ("ebr-3", {"vi_ph": 3.5, "vi_hold_minutes": 55}),
    ("ebr-4", {"a280_reading": .746, "dilution_factor": 100, "filter_bubble_point_mbar": 3200}),
], ids=["TC-09-exception", "TC-10-timer", "TC-10-integrity"])
def test_ebr_breach_persists_the_recorded_exception(client, step, reading):
    result = record(client, "POST", f"manufacturing/steps/{step}", {**SIGNATURE, **reading}, "production", 409)
    assert result["program"]["version"] == read(client)["version"]
    row = next(r for r in read(client)["manufacturing"]["steps"] if r["step_id"] == step)
    assert row["status"] == "exception_hold" and row["ipc_verified"] is False
    assert all(row[key] == value for key, value in reading.items())


def test_tc11_sst_failure_marks_run_invalid(client):
    old_oos = read(client)["qc"]["oos_records"]
    updated = record(client, "PATCH", "qc/assays/LIMS-409-01/sst", {"resolution_rs": 1.4}, "qc")["program"]["qc"]
    assert updated["assays"][0]["status"] == "invalid_sst"
    assert updated["assays"][0]["sst"]["sst_passed"] is False
    assert updated["oos_records"] == old_oos


def test_tc13_six_rising_observations_and_stability_estimate(client):
    for index, value in enumerate((1.05, 1.09, 1.14, 1.21, 1.29, 1.38)):
        qc = record(client, "POST", "qc/trend", {"lot_id": f"NEW-{index}", "value": value}, "qc")["program"]["qc"]
        assert qc["control_chart"]["six_point_trend_oot"] == (index == 5)
    assert qc["stability_regression"] == {
        "slope_per_month": .0257, "intercept": 1.202, "predicted_crossing_months": 31.1,
    }


def test_tc14_unreconciled_count_blocks_release(client):
    record(client, "PATCH", "manufacturing/yield-reconciliation",
           dict(good_vials=39000, qc_sample_vials=420, rejected_vials=180), "production")
    assert not gate(client, "G08")
    record(client, "POST", "qa/release", dict(decision="release_lot", signing_meaning="QP disposition",
                                               rationale="Review filed"), "qa", 409)
    assert read(client)["qa"]["issued_coa"] is None


def test_tc20_incompatible_equipment_records_a_hold(client):
    recipe = record(client, "PATCH", "cmc/biovia-recipe/site", {"site_id": "EU-Dublin-2000L"},
                    "scientist", 409)["program"]["cmc"]["biovia_recipe"]
    assert recipe["site_column_cm"] < recipe["required_column_cm"] and not recipe["download_verified"]


def test_tc20_qa_approves_revision_with_sha256(client):
    recipe = record(client, "POST", "cmc/biovia-recipe/approve", {"record_id": "QA-WX409-33"},
                    "qa")["program"]["cmc"]["biovia_recipe"]
    assert recipe["active_version"] == "v3.3" and recipe["lifecycle_status"] == "Effective"
    assert re.fullmatch(r"[a-f0-9]{64}", recipe["recipe_sha256"])


def test_tc22_dcs_override_blocks_ebr_until_readback(client):
    route = "manufacturing/control-recipe/readback"
    phase = {"phase_id": "ph-dsp-02"}
    assert gate(client, "G09")
    record(client, "POST", route, {**phase, "mode": "inject_override"}, "production", 409)
    assert not gate(client, "G09")
    blocked = record(client, "POST", "manufacturing/steps/ebr-3", SIGNATURE, "production", 409)
    assert "recipe" in blocked["message"].lower()
    record(client, "POST", route, {**phase, "mode": "verify_readback"}, "production")
    assert gate(client, "G09")


@pytest.mark.parametrize("body", [{"kind": "resin", "id": "res-proa", "current_cycles": 100},
                                 {"kind": "hold", "id": "ht-proa", "elapsed_hours": 27}])
def test_tc23_recorded_lifetime_or_hold_breach_blocks_signature(client, body):
    record(client, "PATCH", "manufacturing/interlocks", body, "production", 409)
    assert not gate(client, "G04")
    result = record(client, "POST", "manufacturing/steps/ebr-3", SIGNATURE, "production", 409)
    assert "hold-time" in result["message"].lower() or "lifetime" in result["message"].lower()


def test_tc24_expired_equipment_and_temperature_excursions(client):
    route = "manufacturing/interlocks"
    record(client, "PATCH", route, {"kind": "equipment", "id": "AKTA-P-04", "cip_sip_state": "CHT_Expired"},
           "production", 409)
    assert not gate(client, "G03")
    for hours, temp, duration, mkt, expected in [(716, 10.2, 4, 5.04, 200), (648, 28, 72, 12.14, 409)]:
        result = record(client, "PATCH", route, dict(kind="cold_chain", normal_temp_c=5, normal_hours=hours,
                        excursion_temp_c=temp, excursion_hours=duration, upper_mkt_limit_c=8), "production", expected)
        measured = result["program"]["manufacturing"]["cold_chain_result"]
        assert measured["mkt_celsius"] == mkt and measured["within_budget"] == (expected == 200)


def test_tc21_fixed_reference_formulation_matches_typescript(client):
    for arginine, viscosity, osm in [(0, 18.8, 262), (60, 7.2, 371)]:
        cmc = record(client, "PATCH", "cmc/formulation", {"protein_conc_mg_ml": 150, "arginine_mm": arginine},
                     "scientist")["program"]["cmc"]
        assert cmc["formulation_result"]["predicted_viscosity_cp"] == pytest.approx(viscosity, abs=.01)
        assert cmc["formulation_result"]["osmolality_mosm_kg"] == osm


def test_tc17_fixed_catalog_identity(client):
    for pid in ("WX-712", "WX-409"):
        base=f"/api/v3/programs/{pid}"
        record_id=client.get(base,headers=headers("qa")).json()["discovery"]["variants"][0]["variant_id"]
        result=client.get(f"{base}/reference-identity/{record_id}",headers=headers("qa")).json()
        match=result["matches"][0]
        if pid=="WX-712":
            assert match["inn_name"]=="Trastuzumab" and match["risk_level"]=="high_fto_block"
        else:
            assert match["risk_level"]!="high_fto_block"


def test_tc28_retrospective_quality_associations(client):
    data = dict(elutionPh=3.55, resinCycle=94, holdTimeHours=21, harvestTempC=34.2, conductivityMsCm=6.1,
                record_id="TC28-observations")
    review = record(client, "POST", "qc/golden-batch-review", data, "qc")["program"]["qc"]["golden_batch_review"]
    top = review["drivers"][:3]
    assert "洗脱 pH" in top[0]["param_name"] and top[0]["z_score"] == -3.33
    assert {"cycles", "h"} == {r["unit"] for r in top[1:]}


def test_tc28_cleaning_residue_component(client):
    route = "validation/cleaning-maco"
    passed = record(client, "PATCH", route, {"observed_swab_ug": 6.8}, "validation")["program"]["validation"]
    output = passed["cleaning_maco_result"]
    assert (output["maco_mg"], output["swab_limit_ug"], output["rinse_limit_ppm"]) == (340, 165.95, .756)
    assert output["observed_pass"] is True
    held = record(client, "PATCH", route, {"observed_swab_ug": 170.95}, "validation", 409)["program"]["validation"]
    assert held["cleaning_maco_result"]["observed_pass"] is False
