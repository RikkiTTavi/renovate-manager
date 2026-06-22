"""Kubernetes / OpenShift job manager — real + simulated.

The operator is built so it can run either against a real OpenShift cluster
or in a fully self-contained simulation mode. ``SIMULATE_K8S=true`` (default)
short-circuits every cluster call and drives jobs through the in-memory
:class:`JobRecord` store + :mod:`app.simulator`.

Real-mode uses the official ``kubernetes`` Python client. We try in-cluster
config first, then ``KUBECONFIG``/``~/.kube/config``. If neither loads, we
flip ``k8s_available=False`` and force simulate mode so the service never
hard-crashes.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

logger = logging.getLogger("renovate-operator.k8s")

# ---------------------------------------------------------------------------
# Configuration (read once at import)
# ---------------------------------------------------------------------------


def _env_bool(name: str, default: bool) -> bool:
    val = os.environ.get(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


SIMULATE_K8S: bool = _env_bool("SIMULATE_K8S", True)
TARGET_NAMESPACE: str = os.environ.get("TARGET_NAMESPACE", "renovate")
SERVICE_ACCOUNT: str = os.environ.get("SERVICE_ACCOUNT", "renovate-runner")
RENOVATE_IMAGE: str = os.environ.get("RENOVATE_IMAGE", "renovate/renovate:39")
RENOVATE_PLATFORM: str = os.environ.get("RENOVATE_PLATFORM", "bitbucket")
RENOVATE_ENDPOINT: str = os.environ.get(
    "RENOVATE_ENDPOINT", "https://api.bitbucket.org/2.0/"
)

# Kubernetes client (lazy import so the module loads even if the package
# isn't installed — simulation mode will still work).
_k8s_client_loaded: bool = False
_k8s_available: bool = False
_BatchApi = None
_CoreV1Api = None


def _load_k8s() -> None:
    """Try to load a Kubernetes config. Idempotent and best-effort."""
    global _k8s_client_loaded, _k8s_available, _BatchApi, _CoreV1Api
    if _k8s_client_loaded:
        return
    _k8s_client_loaded = True

    if SIMULATE_K8S:
        # Don't even try — operator was explicitly told to simulate.
        _k8s_available = False
        return

    try:
        from kubernetes import client, config  # type: ignore
        from kubernetes.client import BatchV1Api, CoreV1Api  # type: ignore
    except ImportError:
        logger.warning(
            "kubernetes python package not installed — falling back to simulate mode"
        )
        _k8s_available = False
        return

    loaded = False
    try:
        config.load_incluster_config()
        loaded = True
        logger.info("kubernetes: loaded in-cluster config")
    except Exception as exc:  # noqa: BLE001
        logger.info("kubernetes: in-cluster config unavailable (%s)", exc)
        try:
            config.load_kube_config()
            loaded = True
            logger.info("kubernetes: loaded kubeconfig")
        except Exception as exc2:  # noqa: BLE001
            logger.warning(
                "kubernetes: kubeconfig unavailable (%s) — forcing simulate mode",
                exc2,
            )

    if loaded:
        _k8s_available = True
        _BatchApi = BatchV1Api()
        _CoreV1Api = CoreV1Api()


def k8s_available() -> bool:
    """True if a real Kubernetes client could be initialised."""
    _load_k8s()
    return _k8s_available and not SIMULATE_K8S


def simulate_active() -> bool:
    """True if the operator is currently running in simulation mode."""
    _load_k8s()
    return SIMULATE_K8S or not _k8s_available


# Reference to the main uvicorn event loop, captured at startup so that
# sync route handlers (which run in a threadpool) can schedule background
# coroutines on it via ``asyncio.run_coroutine_threadsafe``.
_main_loop: Optional[asyncio.AbstractEventLoop] = None


def set_main_loop(loop: asyncio.AbstractEventLoop) -> None:
    """Capture the main event loop. Called from the FastAPI startup hook."""
    global _main_loop
    _main_loop = loop


def get_main_loop() -> Optional[asyncio.AbstractEventLoop]:
    return _main_loop


# ---------------------------------------------------------------------------
# In-memory job store (simulation mode)
# ---------------------------------------------------------------------------


@dataclass
class JobRecord:
    """In-memory representation of a Renovate job (simulation mode)."""

    job_id: str
    repository: str
    base_branch: str = "main"
    dry_run: bool = False
    trigger: str = "manual"
    renovate_config: dict[str, Any] = field(default_factory=dict)
    onboarding: dict[str, Any] = field(default_factory=dict)
    renovate_image: str = RENOVATE_IMAGE
    token_secret_ref: Optional[str] = None
    # Multi-provider: which git platform renovate talks to + its API endpoint.
    # Defaults keep legacy Bitbucket-only behaviour intact.
    platform: str = "bitbucket"
    endpoint: Optional[str] = None

    k8s_job_name: str = ""
    pod_name: str = ""
    status: str = "PENDING"  # PENDING | RUNNING | SUCCESS | FAILED | CANCELLED
    logs: str = ""
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    pr_created: bool = False
    pr_url: Optional[str] = None
    packages_updated: int = 0
    error_message: Optional[str] = None
    duration_ms: Optional[int] = None
    _task: Optional[asyncio.Task] = None  # type: ignore[type-arg]


# Single shared job store keyed by job_id. Simulation mode only — real mode
# queries the cluster directly.
_job_store: dict[str, JobRecord] = {}


def get_record(job_id: str) -> Optional[JobRecord]:
    return _job_store.get(job_id)


def all_records() -> dict[str, JobRecord]:
    return _job_store


# ---------------------------------------------------------------------------
# Metrics helpers
# ---------------------------------------------------------------------------

# Statuses that count as "active" for the ``renovate_jobs_active`` gauge.
_ACTIVE_STATUSES = {"PENDING", "RUNNING"}


def refresh_jobs_active_metric() -> int:
    """Recompute and set ``renovate_jobs_active`` from the in-memory store.

    Counts records whose status is PENDING or RUNNING. Returns the count.
    Safe to call from any thread (Prometheus gauges are thread-safe).
    """
    try:
        from app import metrics

        n = sum(1 for r in _job_store.values() if r.status in _ACTIVE_STATUSES)
        metrics.set_jobs_active(n)
        return n
    except Exception:  # noqa: BLE001 — metrics must never crash callers
        return 0


# ---------------------------------------------------------------------------
# Naming helpers
# ---------------------------------------------------------------------------


def sanitize_name(s: str, max_len: int = 50) -> str:
    """Lowercase + replace non-``[a-z0-9-]`` with ``-``; trim to ``max_len``."""
    s = s.lower()
    s = re.sub(r"[^a-z0-9.-]+", "-", s)
    s = re.sub(r"^[^a-z0-9]+", "", s)
    s = re.sub(r"[^a-z0-9]+$", "", s)
    return s[:max_len].rstrip("-") or "renovate"


def make_k8s_job_name(repository: str) -> str:
    """Build a k8s-friendly job name like ``renovate-<repo>-<short-uuid>``."""
    short = uuid.uuid4().hex[:8]
    repo_part = sanitize_name(repository.replace("/", "-"))
    base = f"renovate-{repo_part}"
    if len(base) > 50:
        base = base[:50].rstrip("-")
    return f"{base}-{short}"


def make_pod_name(job_name: str) -> str:
    """A pod name for the simulation; mimics k8s' ``<job>-<rand>`` convention."""
    return f"{job_name}-pod"


# ---------------------------------------------------------------------------
# Simulation entrypoints
# ---------------------------------------------------------------------------


def create_simulated_job(
    job_id: str,
    repository: str,
    base_branch: str = "main",
    dry_run: bool = False,
    trigger: str = "manual",
    renovate_config: Optional[dict[str, Any]] = None,
    onboarding: Optional[dict[str, Any]] = None,
    renovate_image: Optional[str] = None,
    token_secret_ref: Optional[str] = None,
    platform: str = "bitbucket",
    endpoint: Optional[str] = None,
) -> JobRecord:
    """Create an in-memory job record and start its background simulator task."""
    from app import simulator  # local import to avoid cycle

    k8s_job_name = make_k8s_job_name(repository)
    # Defensive: make sure platform/endpoint are also reflected in the
    # renovate_config dict that gets mounted as config.json — even if the
    # caller (Next.js app) forgot to add them. If the config already has
    # explicit platform/endpoint keys, leave them alone (caller knows best).
    cfg = dict(renovate_config or {"enabled": True})
    cfg.setdefault("platform", platform)
    if endpoint and "endpoint" not in cfg:
        cfg["endpoint"] = endpoint

    record = JobRecord(
        job_id=job_id,
        repository=repository,
        base_branch=base_branch,
        dry_run=dry_run,
        trigger=trigger,
        renovate_config=cfg,
        onboarding=onboarding or {},
        renovate_image=renovate_image or RENOVATE_IMAGE,
        token_secret_ref=token_secret_ref,
        platform=platform or "bitbucket",
        endpoint=endpoint,
        k8s_job_name=k8s_job_name,
        pod_name=make_pod_name(k8s_job_name),
        # Spec wants the POST /jobs response to report RUNNING immediately;
        # the simulator coroutine will set started_at + append logs shortly.
        status="RUNNING",
    )
    _job_store[job_id] = record

    # Schedule the simulator on the main uvicorn event loop. Sync route
    # handlers run in a threadpool, so we use ``run_coroutine_threadsafe`` to
    # hand the coroutine back to the loop that's actually running.
    from app import simulator  # local import to avoid cycle

    loop = get_main_loop()
    if loop is not None and loop.is_running():
        future = asyncio.run_coroutine_threadsafe(
            simulator.run_simulated_job(record), loop
        )
        # Stash the future so cancellation can target it; we also keep a
        # reference to avoid GC. The future resolves to None on completion.
        record._task = future  # type: ignore[assignment]
    else:
        # Fallback: no main loop captured (shouldn't happen in normal
        # operation) — try get_running_loop as a last resort.
        try:
            loop = asyncio.get_running_loop()
            record._task = loop.create_task(simulator.run_simulated_job(record))  # type: ignore[assignment]
        except RuntimeError:
            logger.error("no event loop available to run simulator for %s", job_id)
            record.status = "FAILED"
            record.error_message = "no event loop available"
    # Reflect the new (RUNNING) job in the active-jobs Prometheus gauge.
    refresh_jobs_active_metric()
    return record


def cancel_simulated_job(job_id: str) -> bool:
    """Cancel a running simulated job. Returns True if cancelled."""
    record = _job_store.get(job_id)
    if not record:
        return False
    task = record._task
    if task is not None and not _task_done(task):
        try:
            task.cancel()
        except Exception:  # noqa: BLE001
            logger.debug("task.cancel() raised", exc_info=True)
    record.status = "CANCELLED"
    record.completed_at = datetime.now(timezone.utc)
    if record.started_at:
        record.duration_ms = int(
            (record.completed_at - record.started_at).total_seconds() * 1000
        )
    # Bump the per-level log-line counter for the cancellation notice so
    # ``renovate_logs_lines_total{level="warn"}`` reflects every emitted line.
    cancel_line = " WARN: Job cancelled by user"
    record.logs += cancel_line + "\n"
    try:
        from app import log_parser, metrics

        parsed = log_parser.parse_log_line(cancel_line, fallback_ts=record.started_at)
        if parsed is not None:
            metrics.inc_log_line(parsed["level"])
    except Exception:  # noqa: BLE001
        pass
    # Bump the cancelled-jobs counter + refresh the active-jobs gauge. We do
    # NOT observe a duration histogram sample for cancellations per spec.
    try:
        from app import metrics as _metrics

        _metrics.inc_job_total("cancelled")
        refresh_jobs_active_metric()
    except Exception:  # noqa: BLE001
        pass
    return True


def _task_done(task: Any) -> bool:
    """True if a background task (asyncio.Task or concurrent.futures.Future) is done."""
    done = getattr(task, "done", None)
    if callable(done):
        try:
            return bool(done())
        except Exception:  # noqa: BLE001
            return False
    return False


# ---------------------------------------------------------------------------
# Real k8s manifest builder + API wrappers
# ---------------------------------------------------------------------------


def build_job_manifest(
    *,
    job_name: str,
    repository: str,
    base_branch: str,
    dry_run: bool,
    renovate_config: dict[str, Any],
    renovate_image: Optional[str] = None,
    token_secret_ref: Optional[str] = None,
    platform: str = "bitbucket",
    endpoint: Optional[str] = None,
) -> dict[str, Any]:
    """Build a Kubernetes V1Job manifest as a plain dict.

    The dict is shaped to match the ``kubernetes`` client's ``V1Job`` schema
    so it can be passed to ``BatchV1Api().create_namespaced_job`` after
    deserialization, but it's also useful as documentation/inspection.

    The renovate container env vars ``RENOVATE_PLATFORM`` and (when provided)
    ``RENOVATE_ENDPOINT`` are driven by the request — not the global defaults
    — so a single operator can target Bitbucket, GitHub Enterprise and
    GitLab self-hosted repos concurrently.

    Token handling: the same ``tokenSecretRef`` Secret is mounted for every
    platform. Its ``token`` key (read into ``RENOVATE_TOKEN``) holds the
    platform-appropriate credential — a Bitbucket app password, a GitHub PAT
    (with ``repo`` scope), or a GitLab PAT (with ``api`` scope). Renovate
    reads ``RENOVATE_TOKEN`` for all platforms, so no per-platform env var is
    needed. (For GitHub the renovate image would also accept
    ``RENOVATE_GITHUB_TOKEN`` and for GitLab ``RENOVATE_GITLAB_TOKEN`` —
    leaving those unset is fine as long as ``RENOVATE_TOKEN`` is populated.)
    """
    image = renovate_image or RENOVATE_IMAGE
    repo_label = sanitize_name(repository.replace("/", "-"))[:63] or "repo"

    # Defensive: ensure platform/endpoint are present in the mounted
    # config.json so renovate picks them up even if env vars are ignored.
    cfg = dict(renovate_config or {"enabled": True})
    plat = (platform or "bitbucket").strip().lower() or "bitbucket"
    cfg.setdefault("platform", plat)
    if endpoint and "endpoint" not in cfg:
        cfg["endpoint"] = endpoint

    config_json = json.dumps(cfg)
    config_b64 = base64.b64encode(config_json.encode("utf-8")).decode("ascii")

    # RENOVATE_PLATFORM is always set (dynamic, from the request).
    # RENOVATE_ENDPOINT is only set when the caller provided one so we don't
    # override renovate's per-platform default with a stale global value.
    env: list[dict[str, Any]] = [
        {"name": "RENOVATE_PLATFORM", "value": plat},
        {"name": "RENOVATE_REPOSITORIES", "value": repository},
        {"name": "RENOVATE_BASE_BRANCHES", "value": base_branch},
        {"name": "RENOVATE_CONFIG_FILE", "value": "/opt/renovate/config.json"},
        {"name": "LOG_FORMAT", "value": "text"},
    ]
    if endpoint:
        env.append({"name": "RENOVATE_ENDPOINT", "value": endpoint})
    if dry_run:
        env.append({"name": "RENOVATE_DRY_RUN", "value": "true"})

    if token_secret_ref:
        env.append(
            {
                "name": "RENOVATE_TOKEN",
                "valueFrom": {
                    "secretKeyRef": {
                        "name": token_secret_ref,
                        "key": "token",
                    }
                },
            }
        )

    manifest: dict[str, Any] = {
        "apiVersion": "batch/v1",
        "kind": "Job",
        "metadata": {
            "name": job_name,
            "namespace": TARGET_NAMESPACE,
            "labels": {
                "app": "renovate",
                "repository": repo_label,
                "managed-by": "renovate-operator",
            },
        },
        "spec": {
            "backoffLimit": 0,
            "ttlSecondsAfterFinished": 86400,
            "template": {
                "spec": {
                    "restartPolicy": "Never",
                    "serviceAccountName": SERVICE_ACCOUNT,
                    "containers": [
                        {
                            "name": "renovate",
                            "image": image,
                            "env": env,
                            "volumeMounts": [
                                {
                                    "name": "renovate-config",
                                    "mountPath": "/opt/renovate",
                                    "readOnly": True,
                                }
                            ],
                        }
                    ],
                    "volumes": [
                        {
                            "name": "renovate-config",
                            "emptyDir": {
                                "medium": "Memory",
                            },
                        }
                    ],
                }
            },
        },
    }

    # Use an init container to materialize the inline config so we don't need
    # a pre-provisioned ConfigMap per repo. Keeps the manifest self-contained.
    init_container = {
        "name": "write-config",
        "image": "busybox:1.36",
        "command": ["/bin/sh", "-c"],
        "args": [f"echo '{config_b64}' | base64 -d > /opt/renovate/config.json"],
        "volumeMounts": [
            {
                "name": "renovate-config",
                "mountPath": "/opt/renovate",
            }
        ],
    }
    manifest["spec"]["template"]["spec"]["initContainers"] = [init_container]
    return manifest


def create_job(spec: dict[str, Any]) -> str:
    """Create a real Kubernetes Job. Returns the job name.

    Raises if the cluster is unreachable; callers should catch and fall back
    to simulation if desired.
    """
    _load_k8s()
    if not k8s_available():
        raise RuntimeError("kubernetes cluster not available")

    from kubernetes import client  # type: ignore

    manifest = build_job_manifest(
        job_name=spec["k8s_job_name"],
        repository=spec["repository"],
        base_branch=spec.get("base_branch", "main"),
        dry_run=spec.get("dry_run", False),
        renovate_config=spec.get("renovate_config", {"enabled": True}),
        renovate_image=spec.get("renovate_image"),
        token_secret_ref=spec.get("token_secret_ref"),
        platform=spec.get("platform", "bitbucket"),
        endpoint=spec.get("endpoint"),
    )
    v1job = client.ApiClient().sanitize_for_serialization(manifest)
    # Re-hydrate into V1Job to keep the call strongly typed.
    job_obj = _deserialize_job(v1job)
    assert _BatchApi is not None
    created = _BatchApi.create_namespaced_job(namespace=TARGET_NAMESPACE, body=job_obj)
    return created.metadata.name


def _deserialize_job(manifest: dict[str, Any]) -> Any:
    """Best-effort deserialization of a manifest dict into a V1Job."""
    try:
        from kubernetes.client import V1Job  # type: ignore
        from kubernetes.client.ApiClient import ApiClient  # type: ignore
    except ImportError:  # pragma: no cover
        return manifest
    return ApiClient()._ApiClient__deserialize(manifest, V1Job)


def get_job_status(job_name: str) -> dict[str, Any]:
    """Return a status dict for a real k8s Job."""
    _load_k8s()
    if not k8s_available():
        raise RuntimeError("kubernetes cluster not available")
    assert _BatchApi is not None
    job = _BatchApi.read_namespaced_job(name=job_name, namespace=TARGET_NAMESPACE)
    pods = _CoreV1Api.list_namespaced_pod(
        namespace=TARGET_NAMESPACE,
        label_selector=f"job-name={job_name}",
    )
    pod_name = pods.items[0].metadata.name if pods.items else None
    succeeded = job.status.succeeded or 0
    failed = job.status.failed or 0
    if succeeded > 0:
        status = "SUCCESS"
    elif failed > 0:
        status = "FAILED"
    elif job.status.active:
        status = "RUNNING"
    else:
        status = "PENDING"
    return {
        "status": status,
        "pod_name": pod_name,
        "started_at": job.status.start_time,
        "completed_at": None,
    }


def get_job_logs(job_name: str) -> str:
    """Return concatenated logs for the (single) pod of a real k8s Job."""
    _load_k8s()
    if not k8s_available():
        raise RuntimeError("kubernetes cluster not available")
    assert _CoreV1Api is not None
    pods = _CoreV1Api.list_namespaced_pod(
        namespace=TARGET_NAMESPACE,
        label_selector=f"job-name={job_name}",
    )
    if not pods.items:
        return ""
    pod_name = pods.items[0].metadata.name
    logs = _CoreV1Api.read_namespaced_pod_log(
        name=pod_name, namespace=TARGET_NAMESPACE
    )
    return logs or ""


def delete_job(job_name: str) -> None:
    """Delete a real k8s Job (cascading)."""
    _load_k8s()
    if not k8s_available():
        raise RuntimeError("kubernetes cluster not available")
    assert _BatchApi is not None
    _BatchApi.delete_namespaced_job(
        name=job_name,
        namespace=TARGET_NAMESPACE,
        propagation_policy="Background",
    )
