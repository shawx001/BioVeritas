from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

Role = Literal["scientist", "production", "qc", "qa", "validation", "sponsor"]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class FixedReferenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModalityDistributionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: Literal["modality_distribution"] | None = None


class NewProgram(BaseModel):
    model_config = ConfigDict(extra="forbid")
    program_code: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9-]{1,48}$")
    molecule_name: Label
    modality: Literal["Bispecific mAb", "ADC Conjugation", "CHO-K1 Perfusion mAb"]
    sponsor_name: Label
    target_indication: Label
    batch_lot_id: Label


class SponsorMilestone(BaseModel):
    code: str
    label: str
    status: str
    note: str


class SponsorDelivery(BaseModel):
    deliverable_id: str
    title: str
    category: str
    version: str
    available: bool
    requires_sponsor_signoff: bool
    signed_by: str | None
    signed_at: str | None
    summary: str


class SpecResult(BaseModel):
    metric: str
    spec: str
    result: str


class CertificateSummary(BaseModel):
    issued: bool
    lot_id: str
    key_specs: list[SpecResult]
    coa_no: str | None = None
    qp_signer: str | None = None
    issued_at: str | None = None
    sha256_hash: str | None = None


class SponsorPortal(BaseModel):
    program_id: str
    program_code: str
    version: int
    molecule_name: str
    sponsor_name: str
    modality: str
    batch_lot_id: str
    target_indication: str
    overall_status_label: str
    sanitized_milestones: list[SponsorMilestone]
    coa_summary: CertificateSummary
    deliverables: list[SponsorDelivery]
    isolation_notice: str

