"""Renovate configuration helpers.

This module provides utilities to build a Renovate ``renovate.json`` config
from an onboarding list and a repository, plus a set of reference default
configurations that the Next.js app can use as starting points. The Next.js
app owns the canonical copy of every onboarding list's config (stored in the
database); these helpers exist so the operator can synthesize or validate a
config when one is missing.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any, Optional


# ---------------------------------------------------------------------------
# Reference / default configs
# ---------------------------------------------------------------------------

def default_configs() -> dict[str, dict[str, Any]]:
    """Return a dictionary of reference onboarding list configs.

    Returns:
        A mapping from a human-friendly name to a Renovate config dict. These
        are intentionally pragmatic starting points; the Next.js app stores
        the authoritative version per onboarding list in its database.
    """
    return {
        "minimal": {
            "enabled": True,
            "extends": ["config:recommended"],
        },
        "frontend": {
            "enabled": True,
            "extends": ["config:recommended", ":enableRenovate", "npm:enableRollback"],
            "lockFileMaintenance": {
                "enabled": True,
                "schedule": ["before 5am on monday"],
            },
            "packageRules": [
                {
                    "description": "Group all minor/patch dev dependencies",
                    "matchDepTypes": ["devDependencies"],
                    "groupName": "devDependencies (non-major)",
                    "groupSlug": "dev-deps",
                    "major": {"enabled": False},
                },
                {
                    "description": "Group ESLint-related packages",
                    "matchPackagePatterns": ["^@typescript-eslint/", "^eslint"],
                    "groupName": "eslint",
                },
            ],
            "semanticCommits": "enabled",
        },
        "backend-python": {
            "enabled": True,
            "extends": ["config:recommended"],
            "pip": {
                "enabled": True,
            },
            "poetry": {
                "enabled": True,
            },
            "packageRules": [
                {
                    "description": "Pin Python dev tools monthly",
                    "matchManagers": ["pip_requirements", "poetry"],
                    "matchPackagePatterns": ["^(black|flake8|mypy|pytest|ruff)$"],
                    "schedule": ["before 5am on monday"],
                    "groupName": "python-dev-tools",
                }
            ],
            "semanticCommits": "enabled",
        },
        "libraries": {
            "enabled": True,
            "extends": ["config:recommended"],
            "publishDisabled": True,
            "semanticCommits": "enabled",
            "semanticCommitType": "chore",
            "semanticCommitScope": "deps",
            "lockFileMaintenance": {"enabled": False},
            "packageRules": [
                {
                    "description": "Disable major updates by default for libraries",
                    "matchUpdateTypes": ["major"],
                    "enabled": False,
                }
            ],
        },
    }


# ---------------------------------------------------------------------------
# Config builder
# ---------------------------------------------------------------------------

def _sanitize_branch(repo: str) -> str:
    """Convert a repository slug into a branch-friendly name fragment."""
    return (
        repo.replace("/", "-")
        .replace(".", "-")
        .replace("_", "-")
        .lower()
        .strip("-")
        or "repo"
    )


def build_renovate_config(
    repo: str,
    onboarding_list: Optional[dict[str, Any]] = None,
    settings: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Build a complete Renovate config for a repository.

    Layers (later wins): reference defaults → onboarding list → settings →
    onboarding PR metadata (title/body/commitMessage). The returned dict is
    a fresh copy so callers can mutate it freely.

    Args:
        repo: ``workspace/repo-name`` slug.
        onboarding_list: Either a config dict directly, or a dict with a
            ``config`` key, or a string naming one of :func:`default_configs`.
        settings: Optional override keys (e.g. ``{"dryRun": True}``).

    Returns:
        A complete Renovate config dict ready to serialize to ``renovate.json``.
    """
    base: dict[str, Any] = deepcopy(default_configs()["minimal"])

    if onboarding_list:
        if isinstance(onboarding_list, str):
            # Treat as a name into default_configs().
            base = deepcopy(default_configs().get(onboarding_list, base))
        elif isinstance(onboarding_list, dict):
            cfg = onboarding_list.get("config", onboarding_list)
            if isinstance(cfg, dict):
                base.update(deepcopy(cfg))

    if settings:
        base.update(deepcopy(settings))

    # Always make sure the repo is explicitly targeted.
    base.setdefault("repository", repo)
    base.setdefault("enabled", True)

    # Sensible branch prefix derived from the repo slug.
    base.setdefault("branchPrefix", f"renovate/{_sanitize_branch(repo)}")

    return base


# ---------------------------------------------------------------------------
# Platform / endpoint helpers
# ---------------------------------------------------------------------------


def platform_endpoint_for(
    platform: str,
    github_url: str = "",
    gitlab_url: str = "",
) -> str:
    """Return the Renovate API endpoint URL for a given git platform.

    Used as a convenience / validation helper — the Next.js app normally sends
    the resolved endpoint in each ``POST /jobs`` request, but having this here
    makes the operator self-sufficient and lets callers compute the expected
    endpoint from just a platform + base URL.

    Args:
        platform: One of ``bitbucket`` | ``github`` | ``gitlab``
            (case-insensitive). Unknown values return ``""``.
        github_url: Base URL of the GitHub Enterprise instance
            (e.g. ``https://github.example.com``). The ``/api/v3`` suffix is
            appended. Ignored for non-github platforms.
        gitlab_url: Base URL of the GitLab self-hosted instance
            (e.g. ``https://gitlab.example.com``). The ``/api/v4`` suffix is
            appended. Ignored for non-gitlab platforms.

    Returns:
        The Renovate API endpoint URL, or ``""`` for an unknown platform.
    """
    p = (platform or "").strip().lower()
    if p == "bitbucket":
        return "https://api.bitbucket.org/2.0"
    if p == "github":
        if not github_url:
            return ""
        return f"{github_url.rstrip('/')}/api/v3"
    if p == "gitlab":
        if not gitlab_url:
            return ""
        return f"{gitlab_url.rstrip('/')}/api/v4"
    return ""


def validate_renovate_config(config: Any) -> tuple[bool, list[str], list[str]]:
    """Pragmatic structural validation of a Renovate config.

    This is *not* a full JSON-schema validator against Renovate's actual
    schema (that schema is large and version-dependent). It checks the
    invariants the operator cares about so the Next.js UI can show feedback.

    Returns:
        ``(valid, errors, warnings)``
    """
    errors: list[str] = []
    warnings: list[str] = []

    if config is None:
        return False, ["config is null"], warnings

    if not isinstance(config, dict):
        return False, ["config must be a JSON object"], warnings

    if "enabled" in config and not isinstance(config["enabled"], bool):
        errors.append("`enabled` must be a boolean")

    if "extends" in config:
        ext = config["extends"]
        if not isinstance(ext, list) or not all(isinstance(x, str) for x in ext):
            errors.append("`extends` must be an array of strings")

    if "packageRules" in config:
        pr = config["packageRules"]
        if not isinstance(pr, list):
            errors.append("`packageRules` must be an array")
        elif not all(isinstance(rule, dict) for rule in pr):
            errors.append("every entry in `packageRules` must be an object")

    for key in ("onboardingPrTitle", "onboardingPrBody", "commitMessage"):
        if key in config and not isinstance(config[key], str):
            errors.append(f"`{key}` must be a string")

    # Warnings: things that are legal but usually a mistake.
    if config.get("enabled") is False:
        warnings.append("`enabled` is false — Renovate will do nothing")

    if "extends" not in config:
        warnings.append("no `extends` key; consider extending `config:recommended`")

    if "schedule" in config and not (
        isinstance(config["schedule"], list)
        or isinstance(config["schedule"], str)
    ):
        errors.append("`schedule` must be a string or array of strings")

    return (len(errors) == 0, errors, warnings)
