import json
import os
from fastapi import HTTPException, Request
from .schemas import Role


DEMO_SPONSORS={"sponsor.aurelia":"Aurelia BioTherapeutics","sponsor.helios":"Helios Oncology Inc.","sponsor.nordic":"Nordic Biopharma AB"}


def actor_info(request: Request):
    from typing import get_args
    role=request.headers.get("X-Actor-Role","")
    name=request.headers.get("X-Actor-Name","").strip()
    if role not in get_args(Role) or not name or len(name)>150:
        raise HTTPException(403,"Role and actor headers required")
    owners=request.app.state.sponsors
    if (name.casefold() in owners)!=(role=="sponsor"):
        raise HTTPException(403,"Actor role is not permitted")
    return role,name


def sponsor_directory():
    values=json.loads(os.environ["BIO_SPONSOR_BINDINGS"]) if "BIO_SPONSOR_BINDINGS" in os.environ else DEMO_SPONSORS
    if not isinstance(values,dict) or not all(isinstance(k,str) and isinstance(v,str) and v.strip() for k,v in values.items()):
        raise ValueError("Invalid BIO_SPONSOR_BINDINGS")
    return {k.casefold():v for k,v in values.items()}

