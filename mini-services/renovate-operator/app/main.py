"""FastAPI application for the Renovate Operator mini-service.

Exposes a small REST API on port 3030 that the Next.js app calls (typically
through a gateway with ``?XTransformPort=3030``). The operator is stateless:
the Next.js app owns the database; full job specs are sent in every request.

Routes:
    GET  /healthz
    GET  /capabilities
    GET  /
    POST /jobs
    GET  /jobs/{jobId}
    POST /jobs/{jobId}/cancel
    GET  /jobs/{jobId}/logs
    POST /validate-config
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app import k8s, renovate_config
from app.models import (
    CancelJobResponse,
    CapabilitiesResponse,
    CreateJobRequest,
    CreateJobResponse,
    HealthResponse,
    JobStatusResponse,
    LogsResponse,
    OnboardingSpec,
    ServiceInfo,
    ValidateConfigResponse,
)

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("renovate-operator")


# ---------------------------------------------------------------------------
# Lifespan: capture the main event loop so sync route handlers (which run in
# a threadpool) can schedule the simulator coroutine on it via
# ``asyncio.run_coroutine_threadsafe``.
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    k8s.set_main_loop(asyncio.get_running_loop())
    logger.info(
        "renovate-operator starting (simulate=%s, k8s_available=%s)",
        k8s.simulate_active(),
        k8s.k8s_available(),
    )
    yield
    logger.info("renovate-operator shutting down")

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(
    title="Renovate Operator",
    description=(
        "Python FastAPI mini-service that operates as the Renovate Operator "
        "for OpenShift. Runs in simulation mode by default; uses the real "
        "kubernetes client when SIMULATE_K8S=false and a kubeconfig / "
        "in-cluster service account is available."
    ),
    version=__version__,
    lifespan=lifespan,
)

# CORS — allow everything for dev (the Next.js app calls cross-origin via the
# gateway with ?XTransformPort=3030).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Root + meta
# ---------------------------------------------------------------------------


@app.get("/", response_model=ServiceInfo, response_model_by_alias=True)
def root() -> ServiceInfo:
    """Return basic service info and the list of available endpoints."""
    endpoints = [
        "GET /healthz",
        "GET /capabilities",
        "GET /",
        "POST /jobs",
        "GET /jobs/{jobId}",
        "POST /jobs/{jobId}/cancel",
        "GET /jobs/{jobId}/logs",
        "POST /validate-config",
    ]
    return ServiceInfo(
        name="renovate-operator",
        version=__version__,
        description="Renovate Operator for OpenShift (Python FastAPI).",
        port=int(os.environ.get("PORT", "3030")),
        simulate=k8s.simulate_active(),
        k8s_available=k8s.k8s_available(),
        endpoints=endpoints,
    )


@app.get("/healthz", response_model=HealthResponse)
def healthz() -> HealthResponse:
    """Liveness/readiness probe."""
    return HealthResponse(
        status="ok",
        simulate=k8s.simulate_active(),
        version=__version__,
    )


@app.get("/capabilities", response_model=CapabilitiesResponse, response_model_by_alias=True)
def capabilities() -> CapabilitiesResponse:
    """Report whether the operator is simulating or wired to a real cluster."""
    return CapabilitiesResponse(
        simulate=k8s.simulate_active(),
        k8s_available=k8s.k8s_available(),
        renovate_image=k8s.RENOVATE_IMAGE,
        namespace=k8s.TARGET_NAMESPACE,
    )


# ---------------------------------------------------------------------------
# Jobs
# ---------------------------------------------------------------------------


@app.post(
    "/jobs",
    response_model=CreateJobResponse,
    response_model_by_alias=True,
    status_code=201,
)
def create_job(req: CreateJobRequest) -> CreateJobResponse:
    """Create and start a Renovate job.

    In simulate mode this spins up a background asyncio task that drives the
    job to completion in ~6 seconds, producing realistic logs. In real mode
    it creates a Kubernetes Job via the official client.
    """
    # Idempotency: if a job with this id already exists, return its record.
    existing = k8s.get_record(req.job_id)
    if existing is not None:
        return CreateJobResponse(
            jobId=existing.job_id,
            k8sJobName=existing.k8s_job_name,
            status=existing.status,
            podName=existing.pod_name,
        )

    if k8s.simulate_active():
        record = k8s.create_simulated_job(
            job_id=req.job_id,
            repository=req.repository,
            base_branch=req.base_branch,
            dry_run=req.dry_run,
            trigger=req.trigger,
            renovate_config=req.renovate_config,
            onboarding=req.onboarding.model_dump(by_alias=True, exclude_none=True),
            renovate_image=req.renovate_image,
            token_secret_ref=req.token_secret_ref,
        )
        return CreateJobResponse(
            jobId=record.job_id,
            k8sJobName=record.k8s_job_name,
            status=record.status,
            podName=record.pod_name,
        )

    # ---- Real k8s path ----------------------------------------------------
    try:
        spec = {
            "k8s_job_name": k8s.make_k8s_job_name(req.repository),
            "repository": req.repository,
            "base_branch": req.base_branch,
            "dry_run": req.dry_run,
            "renovate_config": req.renovate_config,
            "renovate_image": req.renovate_image,
            "token_secret_ref": req.token_secret_ref,
        }
        job_name = k8s.create_job(spec)
        # Mirror into the in-memory store so GET /jobs/{id} can find it; we'll
        # refresh from the cluster on each subsequent call.
        from app.k8s import JobRecord  # local import

        record = JobRecord(
            job_id=req.job_id,
            repository=req.repository,
            base_branch=req.base_branch,
            dry_run=req.dry_run,
            trigger=req.trigger,
            renovate_config=req.renovate_config,
            onboarding=req.onboarding.model_dump(by_alias=True, exclude_none=True),
            renovate_image=req.renovate_image or k8s.RENOVATE_IMAGE,
            token_secret_ref=req.token_secret_ref,
            k8s_job_name=job_name,
            status="RUNNING",
        )
        k8s.all_records()[req.job_id] = record
        return CreateJobResponse(
            jobId=record.job_id,
            k8sJobName=job_name,
            status="RUNNING",
            podName=None,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("real k8s create_job failed")
        raise HTTPException(status_code=502, detail=f"k8s create failed: {exc}") from exc


def _record_to_status(record: k8s.JobRecord) -> JobStatusResponse:
    return JobStatusResponse(
        jobId=record.job_id,
        status=record.status,
        logs=record.logs,
        startedAt=record.started_at,
        completedAt=record.completed_at,
        prCreated=record.pr_created,
        prUrl=record.pr_url,
        packagesUpdated=record.packages_updated,
        errorMessage=record.error_message,
        durationMs=record.duration_ms,
        k8sJobName=record.k8s_job_name,
        podName=record.pod_name,
        simulate=k8s.simulate_active(),
    )


@app.get("/jobs/{job_id}", response_model=JobStatusResponse, response_model_by_alias=True)
def get_job(job_id: str) -> JobStatusResponse:
    """Get job status + latest logs."""
    record = k8s.get_record(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"job {job_id} not found")

    # If we're in real-k8s mode, refresh from the cluster.
    if not k8s.simulate_active() and record.k8s_job_name:
        try:
            live = k8s.get_job_status(record.k8s_job_name)
            record.status = live.get("status", record.status)
            if live.get("pod_name") and not record.pod_name:
                record.pod_name = live["pod_name"]
            if live.get("started_at") and not record.started_at:
                record.started_at = live["started_at"]
            try:
                record.logs = k8s.get_job_logs(record.k8s_job_name) or record.logs
            except Exception:  # noqa: BLE001
                logger.debug("could not fetch live logs", exc_info=True)
        except Exception as exc:  # noqa: BLE001
            logger.warning("could not refresh live job status: %s", exc)

    return _record_to_status(record)


@app.post(
    "/jobs/{job_id}/cancel",
    response_model=CancelJobResponse,
    response_model_by_alias=True,
)
def cancel_job(job_id: str) -> CancelJobResponse:
    """Cancel a running job."""
    record = k8s.get_record(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"job {job_id} not found")

    if k8s.simulate_active():
        ok = k8s.cancel_simulated_job(job_id)
        if not ok:
            raise HTTPException(status_code=409, detail="job could not be cancelled")
        return CancelJobResponse(ok=True, status="CANCELLED")

    # Real mode: delete the k8s job.
    try:
        k8s.delete_job(record.k8s_job_name)
        record.status = "CANCELLED"
        return CancelJobResponse(ok=True, status="CANCELLED")
    except Exception as exc:  # noqa: BLE001
        logger.exception("real k8s delete_job failed")
        raise HTTPException(status_code=502, detail=f"k8s delete failed: {exc}") from exc


@app.get("/jobs/{job_id}/logs", response_model=LogsResponse, response_model_by_alias=True)
def get_logs(job_id: str) -> LogsResponse:
    """Return the full log buffer as JSON."""
    record = k8s.get_record(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"job {job_id} not found")

    if not k8s.simulate_active() and record.k8s_job_name:
        try:
            record.logs = k8s.get_job_logs(record.k8s_job_name) or record.logs
        except Exception:  # noqa: BLE001
            logger.debug("could not fetch live logs", exc_info=True)

    return LogsResponse(
        jobId=record.job_id,
        logs=record.logs,
        status=record.status,
        simulate=k8s.simulate_active(),
    )


# ---------------------------------------------------------------------------
# Config validation + reference configs
# ---------------------------------------------------------------------------


@app.post("/validate-config", response_model=ValidateConfigResponse)
def validate_config(config: Any = Body(...)) -> ValidateConfigResponse:
    """Validate a Renovate config structurally (best-effort, pragmatic).

    The request body is the raw ``renovate.json`` object — no wrapper. We
    accept it as ``Any`` so we can return useful errors for non-object
    payloads instead of letting Pydantic reject them upstream.
    """
    valid, errors, warnings = renovate_config.validate_renovate_config(config)
    return ValidateConfigResponse(valid=valid, errors=errors, warnings=warnings)


# Convenience endpoint so the UI can list the reference configs shipped with
# the operator. Not required by the spec but harmless.
@app.get("/reference-configs")
def reference_configs() -> dict[str, Any]:
    """Return the operator's built-in reference onboarding configs."""
    return renovate_config.default_configs()


# Re-export OnboardingSpec so OpenAPI generation / type-checkers see it.
__all__ = [
    "OnboardingSpec",
    "app",
]
