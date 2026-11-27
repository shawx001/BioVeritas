"""Compare an existing catalog record to the five reference rows from the frontend contract."""
import json
from pathlib import Path
from functools import lru_cache


@lru_cache(maxsize=1)
def _catalog():
    return json.loads((Path(__file__).resolve().parents[1]/"marketed_reference.json").read_text(encoding="utf-8"))


def _identity(a, b):
    if not a or not b:
        return 0.
    span = min(6, abs(len(a)-len(b))+2)
    matches = max(sum(x == y for x,y in zip(a[max(0,-off):],b[max(0,off):]))
                  for off in range(-span,span+1))
    return round(100*matches/max(len(a),len(b)),1)


def catalog_comparison(record):
    vh=record["vh_sequence"]
    region=next((r for r in record["vh_regions"] if r["name"]=="CDR3"),None)
    query=vh[region["start"]-1:region["end"]] if region else vh[96:109]
    rows=[]
    for entry in _catalog():
        pct=_identity(query,entry["cdr3"])
        level="high_fto_block" if pct>=80 else "caution_review" if pct>=60 else "clear"
        rows.append(dict(inn_name=entry["name"],vh_identity_pct=_identity(vh,entry["heavy"]),
                         cdr_h3_identity_pct=pct,risk_level=level))
    return dict(source="workbench_reference_catalog",variant_id=record["variant_id"],
                matches=sorted(rows,key=lambda r:r["cdr_h3_identity_pct"],reverse=True))

