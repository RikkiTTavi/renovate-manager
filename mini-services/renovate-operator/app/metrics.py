"""Prometheus metrics for the Renovate Operator.

Owns a **dedicated** :class:`prometheus_client.CollectorRegistry` (NOT the
module-global default) so that ``uvicorn --reload`` doesn't accumulate
duplicate metric registrations on every reload cycle. All metric objects are
bound to this registry and rendered via :func:`generate_latest`.

Exposes small helper functions (:func:`inc_job_total`, :func:`inc_log_line`,
:func:`inc_pr_created`, :func:`inc_packages_updated`, :func:`observe_duration`,
:func:`set_jobs_active`, :func:`set_simulate`, :func:`set_k8s_available`,
:func:`render`) that the rest of the operator calls. Callers should never
touch the prometheus_client globals directly.

Metrics exposed:

Gauges (current state):
    - ``renovate_operator_up``              — 1
    - ``renovate_operator_simulate``        — 1 in simulate, 0 in real
    - ``renovate_k8s_available``            — 1/0
    - ``renovate_jobs_active``              — PENDING+RUNNING count

Counters (monotonically increasing, labeled):
    - ``renovate_jobs_total{status}``       — success|failed|cancelled
    - ``renovate_logs_lines_total{level}``  — info|warn|error|debug|fatal|other
    - ``renovate_prs_created_total``
    - ``renovate_packages_updated_total``

Histograms:
    - ``renovate_job_duration_seconds``     — buckets
      ``[5, 10, 30, 60, 120, 300, 600, 1800, 3600, +Inf]``
"""

from __future__ import annotations

from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
)
from prometheus_client import disable_created_metrics

# Suppress the synthetic ``*_created`` gauge series that prometheus_client
# emits alongside every Counter / Histogram by default. They aren't required
# for this operator and would clutter the /metrics output.
disable_created_metrics()

# Content type for the /metrics endpoint. prometheus_client exposes
# CONTENT_TYPE_LATEST = "text/plain; version=0.0.4; charset=utf-8" — we pin
# the literal here so the value is explicit and reload-safe.
METRICS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8"

# ---------------------------------------------------------------------------
# Dedicated registry (avoids "Duplicated timeseries" on reload)
# ---------------------------------------------------------------------------

registry = CollectorRegistry()

# ---------------------------------------------------------------------------
# Gauges
# ---------------------------------------------------------------------------

up_gauge = Gauge(
    "renovate_operator_up",
    "1 if the renovate-operator service is up.",
    registry=registry,
)
simulate_gauge = Gauge(
    "renovate_operator_simulate",
    "1 if the operator is running in simulation mode, 0 if it is using a real "
    "Kubernetes/OpenShift cluster.",
    registry=registry,
)
k8s_available_gauge = Gauge(
    "renovate_k8s_available",
    "1 if a real Kubernetes/OpenShift cluster is reachable, 0 otherwise.",
    registry=registry,
)
jobs_active_gauge = Gauge(
    "renovate_jobs_active",
    "Number of PENDING+RUNNING jobs currently tracked in the in-memory store.",
    registry=registry,
)

# ---------------------------------------------------------------------------
# Counters
# ---------------------------------------------------------------------------

jobs_total_counter = Counter(
    "renovate_jobs_total",
    "Number of Renovate jobs that have reached a terminal state, labeled by "
    "final status (success | failed | cancelled).",
    ["status"],
    registry=registry,
)
log_lines_counter = Counter(
    "renovate_logs_lines_total",
    "Number of Renovate log lines emitted by the simulator, labeled by level "
    "(info | warn | error | debug | fatal | other).",
    ["level"],
    registry=registry,
)
prs_created_counter = Counter(
    "renovate_prs_created_total",
    "Number of pull requests created by simulated Renovate jobs.",
    registry=registry,
)
packages_updated_counter = Counter(
    "renovate_packages_updated_total",
    "Total number of dependency packages updated across all simulated Renovate "
    "jobs.",
    registry=registry,
)

# ---------------------------------------------------------------------------
# Histograms
# ---------------------------------------------------------------------------

job_duration_histogram = Histogram(
    "renovate_job_duration_seconds",
    "Wall-clock duration of completed (success or failed) Renovate jobs in "
    "seconds.",
    buckets=(5, 10, 30, 60, 120, 300, 600, 1800, 3600, float("inf")),
    registry=registry,
)

# ---------------------------------------------------------------------------
# Static initial values
# ---------------------------------------------------------------------------

up_gauge.set(1)


# ---------------------------------------------------------------------------
# Helper functions used by the rest of the operator
# ---------------------------------------------------------------------------

_VALID_JOB_STATUSES = {"success", "failed", "cancelled"}
_VALID_LOG_LEVELS = {"info", "warn", "error", "debug", "fatal", "other"}


def inc_job_total(status: str) -> None:
    """Increment ``renovate_jobs_total{status=...}``.

    ``status`` is normalized to lowercase. Unknown statuses are ignored to
    protect the cardinality of the counter.
    """
    status = (status or "").lower()
    if status not in _VALID_JOB_STATUSES:
        return
    jobs_total_counter.labels(status=status).inc()


def inc_log_line(level: str) -> None:
    """Increment ``renovate_logs_lines_total{level=...}``.

    ``level`` is normalized: anything not in
    {info, warn, error, debug, fatal} is bucketed as ``other``.
    """
    level = (level or "").lower()
    if level == "warning":
        level = "warn"
    if level not in _VALID_LOG_LEVELS:
        level = "other"
    log_lines_counter.labels(level=level).inc()


def inc_pr_created() -> None:
    """Increment ``renovate_prs_created_total`` by 1."""
    prs_created_counter.inc()


def inc_packages_updated(n: int) -> None:
    """Increment ``renovate_packages_updated_total`` by ``n`` (no-op if n<=0)."""
    if n and n > 0:
        packages_updated_counter.inc(n)


def observe_duration(seconds: float) -> None:
    """Observe a job duration (seconds) on ``renovate_job_duration_seconds``."""
    try:
        job_duration_histogram.observe(float(seconds))
    except (TypeError, ValueError):
        # Defensive: never let a bad duration value crash the simulator.
        return


def set_jobs_active(n: int) -> None:
    """Set the ``renovate_jobs_active`` gauge."""
    if n < 0:
        n = 0
    jobs_active_gauge.set(n)


def set_simulate(flag: bool) -> None:
    """Set the ``renovate_operator_simulate`` gauge (1/0)."""
    simulate_gauge.set(1 if flag else 0)


def set_k8s_available(flag: bool) -> None:
    """Set the ``renovate_k8s_available`` gauge (1/0)."""
    k8s_available_gauge.set(1 if flag else 0)


def render() -> bytes:
    """Render all metrics in Prometheus text exposition format.

    Returns the raw bytes suitable for a ``Response(content=..., media_type=...)``
    body.
    """
    return generate_latest(registry)


__all__ = [
    "METRICS_CONTENT_TYPE",
    "registry",
    "inc_job_total",
    "inc_log_line",
    "inc_pr_created",
    "inc_packages_updated",
    "observe_duration",
    "set_jobs_active",
    "set_simulate",
    "set_k8s_available",
    "render",
]
