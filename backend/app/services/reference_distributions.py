"""Numeric distributions for the four fixed TC-19 workbench reference scenarios."""
from math import comb
from .bio_science_math import js_fixed


def _pairing(heavy_fraction, light_fraction):
    correct = js_fixed(heavy_fraction * light_fraction * 100, 1)
    homo = js_fixed((1 - heavy_fraction) * 100, 1)
    return dict(correct_heterodimer_pct=correct, homodimer_pct=homo,
                lc_mispair_pct=js_fixed(max(0, 100 - correct - homo), 1))


def _dar(percentages):
    species = [dict(dar=2 * index, pct=js_fixed(pct, 1)) for index, pct in enumerate(percentages)]
    return dict(target_dar=4, species=species, unconjugated_dar0_pct=species[0]["pct"],
                high_dar_ge6_pct=js_fixed(species[3]["pct"] + species[4]["pct"], 1),
                effective_dar_mean=js_fixed(sum(row["dar"] * row["pct"] for row in species) / 100, 2))


def reference_distributions():
    stochastic = [comb(4, k) * .5 ** k * .5 ** (4 - k) * 100 for k in range(5)]
    weights = (.4, 6.8, 89.2, 3.2, .4)
    total = sum(weights)
    return dict(source="workbench_tc19_reference", pairing={
        "baseline": _pairing(.5, .25),
        "kih_charge_pair": _pairing(.96, .945),
    }, dar={
        "stochastic_cys": _dar(stochastic),
        "site_specific": _dar([weight / total * 100 for weight in weights]),
    })
