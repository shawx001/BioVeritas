"""Quality calculations for residue measurements and temperature excursions."""
from math import exp, log


# Retrospective reference values from the workbench's Golden Batch fixture.
GOLDEN_BATCH = (
    ("elutionPh", "PRO-DSP-02 Protein A 洗脱 pH", "pH", 3.75, .06, -.89),
    ("resinCycle", "Protein A 亲和填料累计循环次数", "cycles", 48, 18, .78),
    ("holdTimeHours", "低 pH 中间体室温暂存时间 (Hold-Time)", "h", 11.5, 3.2, .72),
    ("harvestTempC", "上游 2000L 收获期温度", "°C", 34., .35, .41),
    ("conductivityMsCm", "CIEX 精纯缓冲液电导率", "mS/cm", 6.2, .25, -.34),
)


def golden_batch_review(observations):
    rows = []
    for key, name, unit, mean, deviation, correlation in GOLDEN_BATCH:
        reading = observations[key]
        z_score = round((reading - mean) / deviation, 2)
        rows.append(dict(param_name=name, unit=unit, current_batch_val=reading,
                         golden_mean=mean, golden_sd=deviation, z_score=z_score,
                         corr_with_hmw_r=correlation, risk_rank_score=round(abs(z_score * correlation) * 100, 1)))
    return sorted(rows, key=lambda row: row["risk_rank_score"], reverse=True)


def cleaning_maco(m):
    ug = m["pde_ug_day"] * m["next_batch_size_g"] * 1000 / max(1, m["next_max_daily_dose_mg"] * m["safety_factor"])
    mg = round(ug / 1000, 2)
    limit = round(ug * m["swab_area_cm2"] / max(1, m["total_surface_area_cm2"]) * m["recovery_pct"] / 100, 2)
    return dict(maco_mg=mg, swab_limit_ug=limit, rinse_limit_ppm=round(mg/max(1, m["rinse_volume_l"]),3),
                observed_pass=m["observed_swab_ug"] <= limit,
                margin_pct=round(100*(limit-m["observed_swab_ug"])/max(.01, limit),1))


def cold_chain(m):
    t1,t2=m["normal_temp_c"],m["excursion_temp_c"]
    h1,h2=m["normal_hours"],m["excursion_hours"]
    mix=(h1*exp(-10000/(t1+273.15))+h2*exp(-10000/(t2+273.15)))/max(1,h1+h2)
    temp=round(-10000/log(mix)-273.15,2)
    return dict(mkt_celsius=temp,max_temp_c=max(t1,t2),excursion_hours=h2,
                within_budget=temp<=m["upper_mkt_limit_c"] and t2<=25 and h2<=48)

