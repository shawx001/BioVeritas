"""Fixed CUDA hardware self-test and experimental reference provenance."""

import ctypes as ct
import hashlib
import json
import os
import subprocess
from threading import Lock
from contextlib import ExitStack
from pathlib import Path


REFERENCE_URL = "https://files.rcsb.org/download/3I40.cif"
REFERENCE_HASH = "66594e3f81cbc1d4a028e0410f3ff4c37057e53afa239ec38007de9727f147c0"
_INFERENCE_LOCK = Lock()
# This kernel checks 1 + 2 in two packed BF16 lanes using run-time operands.
_PTX = b"""
.version 8.0
.target sm_90
.address_size 64
.visible .entry check_bf16(.param .u64 output, .param .b32 x, .param .b32 y) {
    .reg .b64 addr;
    .reg .b32 a, b, sum;
    ld.param.u64 addr, [output];
    ld.param.b32 a, [x];
    ld.param.b32 b, [y];
    add.rn.bf16x2 sum, a, b;
    st.global.b32 [addr], sum;
    ret;
}
"""


def _reference():
    path = Path(os.environ.get("BIO_REFERENCE_DIR", ".diagnostics")) / "3I40.cif"
    status = "not_installed"
    actual = None
    try:
        with path.open("rb") as handle:
            actual = hashlib.file_digest(handle, "sha256").hexdigest()
        status = "verified" if actual == REFERENCE_HASH else "checksum_mismatch"
    except FileNotFoundError:
        pass
    except OSError:
        status = "unreadable"
    return {"pdb_id": "3I40", "source": REFERENCE_URL, "experimental_method": "X-ray diffraction",
            "resolution_angstrom": 1.85, "status": status,
            "expected_sha256": REFERENCE_HASH, "actual_sha256": actual}


def _cuda_smoke():
    if os.name == "nt":
        # Load the OS-installed display driver explicitly from System32.
        driver = ct.WinDLL("nvcuda.dll", winmode=0x00000800)
    else:
        driver = ct.CDLL("libcuda.so.1")

    def call(name, *args):
        status = getattr(driver, name)(*args)
        if status != 0:
            detail = "out of device memory" if status == 2 else f"CUDA driver code {status}"
            raise RuntimeError(f"{name}: {detail}")

    call("cuInit", 0)
    device = ct.c_int()
    call("cuDeviceGet", ct.byref(device), 0)
    name = ct.create_string_buffer(256)
    call("cuDeviceGetName", name, len(name), device)
    total = ct.c_size_t()
    call("cuDeviceTotalMem_v2", ct.byref(total), device)
    with ExitStack() as cleanup:
        context = ct.c_void_p()
        call("cuCtxCreate_v2", ct.byref(context), 0, device)
        cleanup.callback(call, "cuCtxDestroy_v2", context)
        module = ct.c_void_p()
        call("cuModuleLoadData", ct.byref(module), ct.c_char_p(_PTX))
        cleanup.callback(call, "cuModuleUnload", module)
        kernel = ct.c_void_p()
        call("cuModuleGetFunction", ct.byref(kernel), module, ct.c_char_p(b"check_bf16"))
        allocation = ct.c_uint64()
        call("cuMemAlloc_v2", ct.byref(allocation), ct.c_size_t(4))
        cleanup.callback(call, "cuMemFree_v2", allocation)
        args = (allocation, ct.c_uint32(0x3F803F80), ct.c_uint32(0x40004000))
        params = (ct.c_void_p * len(args))(*(ct.addressof(arg) for arg in args))
        call("cuLaunchKernel", kernel, 1, 1, 1, 1, 1, 1, 0, None, params, None)
        call("cuCtxSynchronize")
        value = ct.c_uint32()
        call("cuMemcpyDtoH_v2", ct.byref(value), allocation, ct.c_size_t(4))
        if value.value != 0x40404040:
            raise RuntimeError("Unexpected BF16 arithmetic result")
        free = ct.c_size_t()
        available_total = ct.c_size_t()
        call("cuMemGetInfo_v2", ct.byref(free), ct.byref(available_total))
        return {"status": "passed", "device": name.value.decode("utf-8", "replace"),
                "total_mib": total.value // (1024 ** 2), "free_mib_at_sample": free.value // (1024 ** 2),
                "bf16_verified": True, "explicit_buffer_bytes": 4, "peak_vram_mib": None}


def reference_check():
    """Check the installed driver on demand and report experimental data provenance."""
    mode = os.environ.get("BIO_AI_MODE", "proxy").lower()
    if mode == "rtx5080":
        try:
            hardware = _cuda_smoke()
        except (OSError, RuntimeError, AttributeError) as exc:
            hardware = {"status": "unavailable", "reason": str(exc), "bf16_verified": False}
    else:
        hardware = {"status": "not_requested" if mode == "proxy" else "invalid_mode",
                    "bf16_verified": False}
    return {"model_backend": "deterministic_proxy", "iptm_is_real_folding": False, "iptm": None,
            "fold_status": "not_run", "reference": _reference(), "hardware": hardware}


def fixed_inference():
    """Run the immutable 3I40 test case in the isolated GPU interpreter."""
    base = {"reference":"3I40","model_backend":"deterministic_proxy","iptm":None,"iptm_is_real_folding":False}
    if os.environ.get("BIO_AI_MODE","proxy").lower() != "rtx5080":
        return 200, {**base,"fold_status":"not_requested"}
    root = Path(__file__).resolve().parents[2]
    python = root.parent / ".gpu-reference" / "Scripts" / "python.exe"
    if not python.is_file():
        return 503, {**base,"fold_status":"unavailable","reason":"GPU reference environment is missing"}
    if not _INFERENCE_LOCK.acquire(blocking=False):
        return 409, {**base,"fold_status":"busy"}
    try:
        result = subprocess.run([str(python),str(root/"scripts"/"run_fixed_reference.py")],
                                cwd=root,capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=600,
                                env={**os.environ,"PYTHONIOENCODING":"utf-8"})
        reports = [line.removeprefix("BIO_REFERENCE_RESULT=") for line in result.stdout.splitlines()
                   if line.startswith("BIO_REFERENCE_RESULT=")]
        if result.returncode or len(reports)!=1:
            return 503, {**base,"fold_status":"failed","reason":"Reference model run failed"}
        return 200, json.loads(reports[0])
    except (OSError,ValueError,subprocess.TimeoutExpired):
        return 503, {**base,"fold_status":"failed","reason":"Reference model run did not complete"}
    finally:
        _INFERENCE_LOCK.release()


def latest_reference(report_dir=None):
    directory = Path(report_dir) if report_dir else Path(__file__).resolve().parents[2]/".diagnostics"
    paths = sorted(directory.glob("insulin-*/reference_report.json"), key=lambda p:p.stat().st_mtime, reverse=True)
    for path in paths:
        try:
            report=json.loads(path.read_text(encoding="utf-8"))
            if report.get("reference")!="3I40" or report.get("iptm_is_real_folding") is not True:
                continue
            output=path.parent/"boltz_results_insulin_3i40"/"predictions"/"insulin_3i40"
            conf=json.loads((output/"confidence_insulin_3i40_model_0.json").read_text(encoding="utf-8"))
            with (output/"insulin_3i40_model_0.cif").open("rb") as structure:
                valid=hashlib.file_digest(structure,"sha256").hexdigest()==report["boltz1"]["structure_sha256"]
            if valid and type(conf["iptm"]) is float and 0<=conf["iptm"]<=1 and conf["iptm"]==report["iptm"]:
                return report
        except (OSError,ValueError,TypeError,KeyError):
            continue
    return None
