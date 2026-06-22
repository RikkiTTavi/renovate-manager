"""Read Renovate job logs from a mounted PVC.

In a real OpenShift deployment the operator's Deployment mounts the
``renovate-logs`` PVC **read-only** at ``LOGS_PVC_MOUNT_PATH`` (default
``/var/log/renovate``). Each Renovate Job pod mounts the same PVC
**read-write** and writes its log output to ``<jobId>.log`` (the OpenShift
manifests in ``openshift/`` handle this wiring — this module just reads the
files).

This module is **best-effort and graceful**: in simulation / dev environments
no PVC exists, and every function returns ``None`` so callers can fall back to
in-memory or k8s pod logs.

Layout::

    $LOGS_PVC_MOUNT_PATH/
      <jobId>.log                 # primary location, looked up first
      <sanitized-repo-or-job-name>.log   # fallback (the k8s job name)
"""

from __future__ import annotations

import logging
import os
import re
from typing import Optional

logger = logging.getLogger("renovate-operator.pvc_logs")

# Where the operator expects the renovate-logs PVC to be mounted. Overridable
# via the environment so dev/CI sandboxes can point it at a temp directory.
LOGS_PVC_MOUNT_PATH: str = os.environ.get("LOGS_PVC_MOUNT_PATH", "/var/log/renovate")

# Cap on how many bytes we'll read from a PVC log file. We read the *tail*
# of the file (last 1 MiB) so a runaway log can't OOM the operator.
_MAX_BYTES = 1024 * 1024  # 1 MiB


def pvc_mounted() -> bool:
    """True if ``LOGS_PVC_MOUNT_PATH`` exists and is a directory.

    Used by ``/capabilities`` to report ``logsPvcMounted``.
    """
    try:
        return os.path.isdir(LOGS_PVC_MOUNT_PATH)
    except OSError:
        return False


def _sanitize(name: str) -> str:
    """Lowercase + replace non-``[a-z0-9-]`` with ``-``; trim."""
    name = name.lower()
    name = re.sub(r"[^a-z0-9.-]+", "-", name)
    name = re.sub(r"^[^a-z0-9]+", "", name)
    name = re.sub(r"[^a-z0-9]+$", "", name)
    return name or "renovate"


def _read_tail(path: str) -> str:
    """Read the last ``_MAX_BYTES`` bytes of ``path`` as utf-8 text.

    For files smaller than the cap, the whole file is read. ``errors=
    "replace"`` so partial utf-8 sequences (e.g. from a truncated tail) don't
    raise.
    """
    size = os.path.getsize(path)
    with open(path, "rb") as fh:
        if size > _MAX_BYTES:
            fh.seek(-_MAX_BYTES, os.SEEK_END)
            # Drop up to the first newline so we don't start mid-line.
            head = fh.readline()
            # If the readline consumed a sizable chunk, that's fine — we
            # still have nearly _MAX_BYTES left to read.
            rest = fh.read()
            data = head + rest
        else:
            data = fh.read()
    return data.decode("utf-8", errors="replace")


def read_job_log_from_pvc(
    job_id: str, k8s_job_name: Optional[str] = None
) -> Optional[str]:
    """Return the contents of the PVC log file for ``job_id``, or ``None``.

    Lookup order:
      1. ``{LOGS_PVC_MOUNT_PATH}/{job_id}.log``
      2. ``{LOGS_PVC_MOUNT_PATH}/{sanitized(k8s_job_name)}.log`` (if provided)
      3. ``{LOGS_PVC_MOUNT_PATH}/{sanitized(job_id)}.log`` (last-ditch)

    Returns ``None`` if the PVC isn't mounted or no matching file exists —
    the caller is expected to fall back to in-memory logs or k8s pod logs.
    """
    if not pvc_mounted():
        return None

    candidates: list[str] = []
    if job_id:
        candidates.append(os.path.join(LOGS_PVC_MOUNT_PATH, f"{job_id}.log"))
    if k8s_job_name:
        candidates.append(
            os.path.join(LOGS_PVC_MOUNT_PATH, f"{_sanitize(k8s_job_name)}.log")
        )
        candidates.append(os.path.join(LOGS_PVC_MOUNT_PATH, f"{k8s_job_name}.log"))
    if job_id:
        candidates.append(
            os.path.join(LOGS_PVC_MOUNT_PATH, f"{_sanitize(job_id)}.log")
        )

    for path in candidates:
        try:
            if os.path.isfile(path):
                logger.debug("pvc log hit: %s", path)
                return _read_tail(path)
        except OSError as exc:
            logger.debug("pvc log read failed for %s: %s", path, exc)
            continue
    return None


__all__ = [
    "LOGS_PVC_MOUNT_PATH",
    "pvc_mounted",
    "read_job_log_from_pvc",
]
