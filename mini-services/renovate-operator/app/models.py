"""Pydantic v2 request/response models for the Renovate Operator API.

These models define the contract between the Next.js gateway/frontend and this
Python operator service. The operator is stateless — full job specifications
are sent in every request and in-memory state is used only for the simulation
mode. Real Kubernetes mode queries the cluster directly for status/logs.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field, ConfigDict


# Shared config: allow both snake_case field names AND camelCase aliases to
# populate models. `populate_by_name=True` lets us construct instances with
# the Python field name in code, while `by_alias=True` on responses emits the
# camelCase names the Next.js app expects.
_BASE_CONFIG = ConfigDict(populate_by_name=True, extra="allow")


# ---------------------------------------------------------------------------
# Shared / scalar models
# ---------------------------------------------------------------------------


class OnboardingSpec(BaseModel):
    """Onboarding PR configuration passed through from the onboarding list."""

    model_config = _BASE_CONFIG

    pr_title: Optional[str] = Field(default=None, alias="prTitle")
    pr_body: Optional[str] = Field(default=None, alias="prBody")
    commit_message: Optional[str] = Field(default=None, alias="commitMessage")

    def to_renovate_keys(self) -> dict[str, Any]:
        """Translate the onboarding spec into the keys Renovate understands."""
        out: dict[str, Any] = {}
        if self.pr_title:
            out["onboardingPrTitle"] = self.pr_title
        if self.pr_body:
            out["onboardingPrBody"] = self.pr_body
        if self.commit_message:
            out["commitMessage"] = self.commit_message
        return out


# ---------------------------------------------------------------------------
# POST /jobs
# ---------------------------------------------------------------------------


class CreateJobRequest(BaseModel):
    """Full specification for a Renovate job, sent by the Next.js app."""

    model_config = _BASE_CONFIG

    job_id: str = Field(..., alias="jobId")
    repository: str
    base_branch: str = Field(default="main", alias="baseBranch")
    dry_run: bool = Field(default=False, alias="dryRun")
    trigger: str = Field(default="manual")
    renovate_config: dict[str, Any] = Field(
        default_factory=lambda: {"enabled": True}, alias="renovateConfig"
    )
    onboarding: OnboardingSpec = Field(default_factory=OnboardingSpec)
    renovate_image: Optional[str] = Field(default=None, alias="renovateImage")
    token_secret_ref: Optional[str] = Field(default=None, alias="tokenSecretRef")
    # Multi-provider support: which git platform to run renovate against and
    # the API endpoint renovate should use. Both are optional with sensible
    # defaults so existing Bitbucket-only callers keep working unchanged.
    #   platform: one of "bitbucket" | "github" | "gitlab"
    #   endpoint: e.g. "https://api.bitbucket.org/2.0",
    #             "https://github.example.com/api/v3" (GitHub Enterprise),
    #             "https://gitlab.example.com/api/v4" (GitLab self-hosted)
    platform: str = Field(default="bitbucket", alias="platform")
    endpoint: Optional[str] = Field(default=None, alias="endpoint")


class CreateJobResponse(BaseModel):
    """Returned immediately after a job is created/started."""

    model_config = _BASE_CONFIG

    job_id: str = Field(..., alias="jobId")
    k8s_job_name: str = Field(..., alias="k8sJobName")
    status: str = "RUNNING"
    pod_name: Optional[str] = Field(default=None, alias="podName")


# ---------------------------------------------------------------------------
# GET /jobs/{jobId}
# ---------------------------------------------------------------------------


class JobStatusResponse(BaseModel):
    """Detailed status of a job, including the latest logs."""

    model_config = _BASE_CONFIG

    job_id: str = Field(..., alias="jobId")
    status: str
    logs: str = ""
    started_at: Optional[datetime] = Field(default=None, alias="startedAt")
    completed_at: Optional[datetime] = Field(default=None, alias="completedAt")
    pr_created: bool = Field(default=False, alias="prCreated")
    pr_url: Optional[str] = Field(default=None, alias="prUrl")
    packages_updated: int = Field(default=0, alias="packagesUpdated")
    error_message: Optional[str] = Field(default=None, alias="errorMessage")
    duration_ms: Optional[int] = Field(default=None, alias="durationMs")
    k8s_job_name: Optional[str] = Field(default=None, alias="k8sJobName")
    pod_name: Optional[str] = Field(default=None, alias="podName")
    simulate: bool = True


# ---------------------------------------------------------------------------
# POST /jobs/{jobId}/cancel
# ---------------------------------------------------------------------------


class CancelJobResponse(BaseModel):
    model_config = _BASE_CONFIG

    ok: bool = True
    status: str = "CANCELLED"


# ---------------------------------------------------------------------------
# GET /jobs/{jobId}/logs
# ---------------------------------------------------------------------------


class LogsResponse(BaseModel):
    model_config = _BASE_CONFIG

    job_id: str = Field(..., alias="jobId")
    logs: str
    status: str
    simulate: bool = True


# ---------------------------------------------------------------------------
# POST /validate-config
# ---------------------------------------------------------------------------


class ValidateConfigResponse(BaseModel):
    model_config = _BASE_CONFIG

    valid: bool
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# GET /healthz, GET /capabilities, GET /
# ---------------------------------------------------------------------------


class HealthResponse(BaseModel):
    model_config = _BASE_CONFIG

    status: str = "ok"
    simulate: bool
    version: str


class CapabilitiesResponse(BaseModel):
    model_config = _BASE_CONFIG

    simulate: bool
    k8s_available: bool = Field(..., alias="k8sAvailable")
    renovate_image: str = Field(..., alias="renovateImage")
    namespace: str
    metrics_enabled: bool = Field(default=True, alias="metricsEnabled")
    logs_pvc_mounted: bool = Field(default=False, alias="logsPvcMounted")
    # Git platforms the operator can target (multi-provider support).
    supported_platforms: list[str] = Field(
        default_factory=lambda: ["bitbucket", "github", "gitlab"],
        alias="supportedPlatforms",
    )


class ServiceInfo(BaseModel):
    """Root route service info."""

    model_config = _BASE_CONFIG

    name: str
    version: str
    description: str
    port: int
    simulate: bool
    k8s_available: bool = Field(..., alias="k8sAvailable")
    endpoints: list[str]


# ---------------------------------------------------------------------------
# GET /jobs/{jobId}/logs/structured
# ---------------------------------------------------------------------------


class StructuredLogLine(BaseModel):
    """A single parsed Renovate log line."""

    model_config = _BASE_CONFIG

    seq: int
    ts: str
    level: str
    message: str
    raw: str


class StructuredLogsResponse(BaseModel):
    """Response shape for ``GET /jobs/{jobId}/logs/structured``."""

    model_config = _BASE_CONFIG

    job_id: str = Field(..., alias="jobId")
    source: str  # "operator" | "pvc"
    lines: list[StructuredLogLine]
    status: str = ""
    simulate: bool = True
