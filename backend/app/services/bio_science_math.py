"""Numerical bookkeeping and QC statistics for existing batch records."""
from decimal import Decimal, ROUND_HALF_UP
from math import ceil, floor, prod
from statistics import mean, stdev


def js_fixed(value, digits):
    """Match Number(value.toFixed(digits)) for finite workbench measurements."""
    if abs(value) >= 1e21:
        return float(value)
    scale = Decimal(1).scaleb(-digits)
    return float(Decimal.from_float(float(value)).quantize(scale, rounding=ROUND_HALF_UP))


def mass_balance(m):
    recovery = prod(m[k] for k in ("yield_harvest", "yield_proa", "yield_vi", "yield_ciex", "yield_nf", "yield_ufdf"))
    crude = m["scale_l"] * m["titer_g_per_l"]
    ds = crude * recovery / 1000
    cycles = max(1, ceil(crude * m["yield_harvest"] / max(1, m["resin_dbc_g_per_l"] * m["column_vol_l"])))
    dose = m["fill_conc_mg_per_ml"] * m["fill_vol_ml"] * (1 + m["overfill_pct"] / 100)
    return dict(crude_protein_kg=round(crude / 1000, 2), overall_recovery_pct=round(recovery * 100, 1),
                net_ds_kg=round(ds, 2), proa_cycles=cycles, theoretical_vials=floor(ds * 1e6 / max(.01, dose)),
                estimated_buffer_l=floor(cycles * m["column_vol_l"] * 14 + m["scale_l"] * .65 + .5))


def control_chart(history, spec):
    values = [r["value"] for r in history]
    avg = mean(values) if values else 0
    sd = stdev(values) if len(values) > 1 else 0
    upper, lower = avg + 3 * sd, max(0, avg - 3 * sd)
    trending = any(all(a < b for a, b in zip(values[i:i+5], values[i+1:i+6]))
                   for i in range(len(values) - 5))
    return dict(mean=round(avg, 3), sd=round(sd, 3), ucl=round(upper, 3), uwl=round(avg+2*sd, 3),
                lcl=round(lower, 3), spec_upper=spec, six_point_trend_oot=trending,
                rule1_violations=[r["lot_id"] for r in history if not lower <= r["value"] <= upper])


def stability(points, limit):
    if not points:
        return dict(slope_per_month=0, intercept=0, predicted_crossing_months=None)
    x, y = mean(p["month"] for p in points), mean(p["value"] for p in points)
    den = sum((p["month"] - x)**2 for p in points)
    slope = sum((p["month"] - x) * (p["value"] - y) for p in points) / den if den else 0
    intercept = y - slope*x
    return dict(slope_per_month=round(slope, 4), intercept=round(intercept, 3),
                predicted_crossing_months=round((limit-intercept)/slope, 1) if slope > .0001 else None)

