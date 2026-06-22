"""Renovate Operator mini-service package.

This package contains the FastAPI application and supporting modules that
operate as the Renovate Operator for OpenShift. The service listens on port
3030 and manages Renovate jobs either in a realistic simulation mode (default
for local development) or against a real Kubernetes/OpenShift cluster when a
kubeconfig / in-cluster service account is available.
"""

__version__ = "1.0.0"
