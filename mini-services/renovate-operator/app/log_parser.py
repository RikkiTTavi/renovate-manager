"""Structured parsing of Renovate (bunyan-ish) log lines.

Renovate's text-mode log format is roughly::

     INFO: <message>
    DEBUG: <message>
    ERROR: <message>
     WARN: <message>
    FATAL: <message>

with multi-line continuations rendered as indented JSON fragments::

          "renovateVersion": "39.7.1"
          "err": {"message": "..."}

This module turns each line into a structured dict so the
``GET /jobs/{jobId}/logs/structured`` endpoint can return a list of
``{seq, ts, level, message, raw}`` objects instead of a raw string.

Parsing rules (kept intentionally tolerant — renovate's output varies across
versions):

* A line that matches ``^\\s*(INFO|WARN|WARNING|ERROR|DEBUG|FATAL|TRACE)\\s*:``
  captures the level (``WARNING`` is normalized to ``WARN``) and the rest of
  the line as the message.
* A line that starts with whitespace + a quoted JSON-ish key
  (``\\s+"[^"]+"\\s*:``, a continuation fragment) is classified as ``DEBUG``
  with the raw line as the message.
* Any other non-empty line is treated as an ``INFO`` continuation with the
  raw line as the message.
* Empty lines are skipped (returns ``None`` from :func:`parse_log_line`).
* Timestamps: if the line contains a quoted ISO-8601 timestamp
  (``"2024-01-02T03:04:05.123Z"``) or a ``"time":"..."`` field, that
  timestamp is used; otherwise ``fallback_ts`` (typically the job start time)
  is used; otherwise ``datetime.utcnow()``.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional

# ---------------------------------------------------------------------------
# Regexes
# ---------------------------------------------------------------------------

# Leading optional whitespace + uppercase level + optional whitespace + colon.
# Captures (level, rest_of_line). Levels match Renovate/bunyan conventions.
_LEVEL_RE = re.compile(
    r"^\s*(INFO|WARN|WARNING|ERROR|DEBUG|FATAL|TRACE)\s*:\s?(.*)$"
)

# Continuation: leading whitespace + a quoted JSON-ish key + colon. We use
# this to classify multi-line JSON fragments emitted by renovate as DEBUG
# continuations rather than INFO noise.
_JSON_FRAGMENT_RE = re.compile(r'^\s+"[^"]+"\s*:')

# A quoted ISO-8601 timestamp, e.g. `"2024-01-02T03:04:05.123Z"`. Tolerant of
# optional milliseconds and optional trailing Z.
_QUOTED_TS_RE = re.compile(
    r'"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)"'
)

# A `"time":"<value>"` field — value can be an ISO string or a unix epoch.
_TIME_KEY_RE = re.compile(r'"time"\s*:\s*"([^"]+)"')


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _normalize_level(level: str) -> str:
    """Normalize a raw level token to the canonical set used in the output."""
    level = level.upper()
    if level == "WARNING":
        return "WARN"
    return level


def _parse_ts(text: str, fallback_ts: Optional[datetime]) -> datetime:
    """Try to extract a timestamp from ``text``; fall back as needed."""
    m = _TIME_KEY_RE.search(text)
    if m:
        ts = _try_parse_ts(m.group(1))
        if ts is not None:
            return ts
    m = _QUOTED_TS_RE.search(text)
    if m:
        ts = _try_parse_ts(m.group(1))
        if ts is not None:
            return ts
    if fallback_ts is not None:
        return fallback_ts
    return datetime.now(timezone.utc)


def _try_parse_ts(s: str) -> Optional[datetime]:
    """Parse an ISO-8601 string into a timezone-aware datetime.

    Returns ``None`` on failure (caller falls back).
    """
    if not s:
        return None
    candidate = s
    # datetime.fromisoformat in 3.11+ accepts the trailing 'Z', but be
    # defensive for older interpreters and edge cases.
    if candidate.endswith("Z"):
        candidate = candidate[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(candidate)
    except ValueError:
        # Maybe a unix epoch?
        try:
            return datetime.fromtimestamp(float(s), tz=timezone.utc)
        except (ValueError, OverflowError):
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _isoformat(dt: datetime) -> str:
    """Render a datetime as ISO-8601 with milliseconds + 'Z' suffix."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def parse_log_line(raw: str, fallback_ts: Optional[datetime] = None) -> Optional[dict]:
    """Parse a single Renovate log line into a structured dict.

    Returns ``None`` for empty/whitespace-only lines so callers can skip
    them without producing a gap in the sequence numbers (see
    :func:`parse_log_text`).
    """
    if raw is None:
        return None
    # Strip the trailing newline only — preserve any other leading/trailing
    # whitespace so continuation detection works. We use ``rstrip("\n")``
    # rather than ``.rstrip()`` because ``.rstrip()`` would eat the leading
    # space that distinguishes `` INFO:`` from ``INFO:``.
    line = raw.rstrip("\r\n")
    if line.strip() == "":
        return None

    ts = _parse_ts(line, fallback_ts)

    m = _LEVEL_RE.match(line)
    if m:
        level = _normalize_level(m.group(1))
        message = m.group(2)
    elif _JSON_FRAGMENT_RE.match(line):
        # Indented JSON continuation fragment.
        level = "DEBUG"
        message = line.strip()
    else:
        # Unknown shape — treat as INFO continuation with the raw line as
        # the message so the caller still sees something useful.
        level = "INFO"
        message = line.strip()

    return {
        "ts": _isoformat(ts),
        "level": level,
        "message": message,
        "raw": line,
    }


def parse_log_text(text: str, fallback_ts: Optional[datetime] = None) -> list[dict]:
    """Parse a multi-line log buffer into a list of structured dicts.

    ``seq`` is assigned sequentially starting at 0, skipping empty lines so
    the seq counter is dense (matches what a JSON log viewer would expect).
    """
    if not text:
        return []
    out: list[dict] = []
    seq = 0
    for raw in text.split("\n"):
        parsed = parse_log_line(raw, fallback_ts=fallback_ts)
        if parsed is None:
            continue
        parsed["seq"] = seq
        # Reorder keys so the output reads naturally: seq, ts, level, message, raw.
        out.append(
            {
                "seq": parsed["seq"],
                "ts": parsed["ts"],
                "level": parsed["level"],
                "message": parsed["message"],
                "raw": parsed["raw"],
            }
        )
        seq += 1
    return out


__all__ = ["parse_log_line", "parse_log_text"]
