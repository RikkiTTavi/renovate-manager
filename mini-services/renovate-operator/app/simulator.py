"""Simulated Renovate job execution.

In development (and in this sandbox without a real OpenShift cluster) the
operator runs in ``SIMULATE_K8S=true`` mode. This module produces realistic
Renovate log lines and a deterministic outcome so that re-querying the same
``jobId`` always returns the same final state.

The simulation is intentionally lightweight: it stages log lines over a few
seconds via an :mod:`asyncio` task and writes the final status / PR metadata
into the shared in-memory job store owned by :mod:`app.k8s`.

Every emitted log line is also counted in the
``renovate_logs_lines_total{level}`` Prometheus counter, and every job
transition to a terminal state bumps ``renovate_jobs_total{status}`` (and,
for SUCCESS, ``renovate_prs_created_total`` / ``renovate_packages_updated_total``)
plus the ``renovate_job_duration_seconds`` histogram for SUCCESS/FAILED.
"""

from __future__ import annotations

import asyncio
import hashlib
import random
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from app import log_parser, metrics

if TYPE_CHECKING:  # pragma: no cover - typing only
    from app.k8s import JobRecord


# ---------------------------------------------------------------------------
# Deterministic outcome helpers
# ---------------------------------------------------------------------------


def _seed(job_id: str) -> int:
    """Derive a stable 32-bit integer seed from a job id."""
    return int(hashlib.sha256(job_id.encode("utf-8")).hexdigest(), 16) % (2**32)


def _determine_outcome(job_id: str) -> str:
    """Pick an outcome deterministically.

    Distribution per the spec:
        - 85% success
        - 10% failed (ran, but something went wrong)
        - 5%  error  (could not run, e.g. auth failure)
    """
    rng = random.Random(_seed(job_id))
    roll = rng.random()
    if roll < 0.85:
        return "SUCCESS"
    if roll < 0.95:
        return "FAILED"
    return "ERROR"


def _should_create_pr(job_id: str) -> bool:
    """70% of successes create a PR."""
    rng = random.Random(_seed(job_id) ^ 0x9E3779B9)
    return rng.random() < 0.70


def _packages_updated(job_id: str) -> int:
    rng = random.Random(_seed(job_id) ^ 0x12345)
    return rng.randint(1, 8)


def _pr_number(job_id: str) -> int:
    rng = random.Random(_seed(job_id) ^ 0xABCDEF)
    return rng.randint(100, 9999)


def _platform_pr_url(
    platform: str | None,
    repo: str,
    pr_no: int,
    endpoint: str | None,
) -> str:
    """Build a platform-appropriate PR URL for the simulated job.

    Falls back to Bitbucket's URL shape (the historical default) when the
    platform is unknown. For GitHub Enterprise / GitLab self-hosted we derive
    the web host from the API endpoint so the link is at least topographically
    correct (API base → web base).
    """
    plat = (platform or "bitbucket").strip().lower()
    if plat == "github":
        # https://github.example.com/api/v3 -> https://github.example.com
        base = (endpoint or "").rstrip("/")
        if base.endswith("/api/v3"):
            base = base[: -len("/api/v3")]
        elif base.endswith("/api"):
            base = base[: -len("/api")]
        elif not base:
            base = "https://github.com"
        return f"{base}/{repo}/pull/{pr_no}"
    if plat == "gitlab":
        # https://gitlab.example.com/api/v4 -> https://gitlab.example.com
        base = (endpoint or "").rstrip("/")
        if base.endswith("/api/v4"):
            base = base[: -len("/api/v4")]
        elif base.endswith("/api"):
            base = base[: -len("/api")]
        elif not base:
            base = "https://gitlab.com"
        return f"{base}/{repo}/-/merge_requests/{pr_no}"
    # Bitbucket (cloud or server) — keep the legacy URL shape.
    return f"https://bitbucket.org/{repo}/pull-requests/{pr_no}"


# ---------------------------------------------------------------------------
# Reference package pool for log realism
# ---------------------------------------------------------------------------

# (package_name, latest_version, manager)
_PACKAGE_POOL = [
    ("lodash", "4.17.21", "npm"),
    ("axios", "1.7.7", "npm"),
    ("typescript", "5.6.3", "npm"),
    ("fastapi", "0.115.0", "pip"),
    ("pydantic", "2.9.2", "pip"),
    ("react", "18.3.1", "npm"),
    ("@types/node", "22.7.5", "npm"),
    ("pytest", "8.3.3", "pip"),
    ("zod", "3.23.8", "npm"),
    ("uvicorn", "0.32.0", "pip"),
]

RENOVATE_VERSION = "39.7.1"


# ---------------------------------------------------------------------------
# Metrics helpers
# ---------------------------------------------------------------------------


def _record_terminal_metrics(record: "JobRecord") -> None:
    """Bump Prometheus counters/gauges when a job reaches a terminal state.

    Called from every terminal branch (SUCCESS, FAILED, ERROR, CANCELLED).
    ``renovate_job_duration_seconds`` is observed only for SUCCESS / FAILED
    per the spec (cancelled jobs don't record a duration observation).
    """
    status = (record.status or "").lower()
    metrics.inc_job_total(status)
    if status == "success":
        if record.pr_created:
            metrics.inc_pr_created()
        if record.packages_updated and record.packages_updated > 0:
            metrics.inc_packages_updated(record.packages_updated)
    if status in ("success", "failed") and record.duration_ms:
        metrics.observe_duration(record.duration_ms / 1000.0)
    # Refresh the active-jobs gauge so the counter reflects the new state.
    try:
        from app import k8s as _k8s

        _k8s.refresh_jobs_active_metric()
    except Exception:  # noqa: BLE001 — metrics must never crash the simulator
        pass


# ---------------------------------------------------------------------------
# Main simulation coroutine
# ---------------------------------------------------------------------------


async def run_simulated_job(record: "JobRecord") -> None:
    """Run a simulated Renovate job to completion.

    Mutates ``record`` in place: appends log lines over time, then sets the
    final status, PR metadata, error message (if any), completion timestamp
    and duration. Designed to be spawned via :func:`asyncio.create_task`.

    Args:
        record: The in-memory :class:`JobRecord` to drive.
    """
    repo = record.repository
    started_at = datetime.now(timezone.utc)
    record.started_at = started_at
    record.status = "RUNNING"
    rng = random.Random(_seed(record.job_id))

    outcome = _determine_outcome(record.job_id)
    chosen = rng.sample(_PACKAGE_POOL, k=rng.randint(1, 3))

    def append(line: str) -> None:
        record.logs += line + "\n"
        # Bump the per-level Prometheus counter for every emitted line so
        # ``renovate_logs_lines_total{level}`` reflects what the simulator
        # actually produced. ``parse_log_line`` is tolerant — it never raises
        # and returns None only for blank lines.
        parsed = log_parser.parse_log_line(line, fallback_ts=started_at)
        if parsed is not None:
            metrics.inc_log_line(parsed["level"])

    # Make sure the active-jobs gauge reflects this new RUNNING job before we
    # emit any logs.
    try:
        from app import k8s as _k8s

        _k8s.refresh_jobs_active_metric()
    except Exception:  # noqa: BLE001
        pass

    # ---- PENDING -> RUNNING ------------------------------------------------
    # Multi-provider: emit a one-line platform/endpoint hint near the start
    # so the simulated logs reflect which git platform renovate is talking to.
    plat = getattr(record, "platform", None) or "bitbucket"
    endpoint = getattr(record, "endpoint", None) or ""
    if endpoint:
        append(f"DEBUG: Using platform={plat} endpoint={endpoint}")
    else:
        append(f"DEBUG: Using platform={plat}")
    append(f" INFO: Repository started (repository={repo})")
    append(f'      "renovateVersion": "{RENOVATE_VERSION}"')
    append(f"DEBUG: Loading repository config (repository={repo})")
    append(
        f"DEBUG: Detected package files (repository={repo}, "
        f"baseBranch={record.base_branch})"
    )
    await asyncio.sleep(rng.uniform(0.4, 0.9))

    # ---- ERROR early-exit path --------------------------------------------
    if outcome == "ERROR":
        append(
            f"ERROR: Failed to initialize platform for repository "
            f"(repository={repo})"
        )
        append(
            '       "err": {"message": "authentication failed: invalid token"}'
        )
        record.status = "FAILED"
        record.error_message = "authentication failed: invalid token"
        _finalize(record, started_at)
        _record_terminal_metrics(record)
        return

    append(f" INFO: Dependency extraction complete (repository={repo})")
    await asyncio.sleep(rng.uniform(0.5, 1.0))

    append(f" INFO: packageFiles with updates (repository={repo})")
    for name, version, mgr in chosen:
        append(
            f" INFO: PackageFile {mgr} "
            f'(repository={repo}, packageFile="package.json")'
        )
        append(
            f'       "{name}": {{"currentVersion":"0.0.0",'
            f'"newValue":"{version}"}}'
        )
    await asyncio.sleep(rng.uniform(0.5, 1.0))

    # ---- FAILED mid-run path ----------------------------------------------
    if outcome == "FAILED":
        branch = f"renovate/{chosen[0][0]}-{rng.randint(1, 9)}"
        append(
            f" WARN: Branch {branch} exists but could not be updated "
            f"(repository={repo})"
        )
        append(
            '       "err": {"message": "branch is out of date with base branch"}'
        )
        append(
            f"ERROR: Repository finished (repository={repo}) in error state"
        )
        record.status = "FAILED"
        record.error_message = "branch is out of date with base branch"
        _finalize(record, started_at)
        _record_terminal_metrics(record)
        return

    # ---- SUCCESS -----------------------------------------------------------
    created_pr = _should_create_pr(record.job_id) and not record.dry_run

    for name, version, _mgr in chosen:
        branch = f"renovate/{name}-{rng.randint(1, 9)}"
        append(f" INFO: Branch created (repository={repo}, branch={branch})")
        await asyncio.sleep(rng.uniform(0.3, 0.7))
        if created_pr:
            append(
                f" INFO: PR created (repository={repo}, branch={branch}, "
                f"prTitle=chore(deps): update dependency {name} to v{version})"
            )

    if record.dry_run:
        append(
            f" INFO: Dry run complete — no changes written (repository={repo})"
        )
        record.pr_created = False
    elif created_pr:
        record.pr_created = True
        record.packages_updated = _packages_updated(record.job_id)
        pr_no = _pr_number(record.job_id)
        record.pr_url = _platform_pr_url(record.platform, repo, pr_no, record.endpoint)
        append(
            f" INFO: PR created (repository={repo}, prUrl={record.pr_url})"
        )
    else:
        # Success but no PR (nothing to do).
        record.pr_created = False
        record.packages_updated = 0
        append(f" INFO: No updates required (repository={repo})")

    duration_s = round(rng.uniform(5.2, 6.8), 1)
    append(f" INFO: Repository finished (repository={repo}) in {duration_s}s")
    record.status = "SUCCESS"
    _finalize(record, started_at)
    _record_terminal_metrics(record)


def _finalize(record: "JobRecord", started_at: datetime) -> None:
    """Set completion timestamp and duration on the record."""
    now = datetime.now(timezone.utc)
    record.completed_at = now
    record.duration_ms = int((now - started_at).total_seconds() * 1000)
