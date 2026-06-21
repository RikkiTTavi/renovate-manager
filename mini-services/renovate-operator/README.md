# Renovate Operator (Python FastAPI mini-service)

A small FastAPI service that acts as the **Renovate Operator** for OpenShift.
It manages Renovate jobs that would otherwise run as Kubernetes ``Job``
resources in a cluster. The Next.js frontend/gateway calls this service over
HTTP; the service is **stateless** (the Next.js app owns the database, full
job specs are sent in every request).

Because this dev sandbox has no real OpenShift cluster, the service runs in
**simulation mode** by default — it mimics Kubernetes job creation, polling,
and log streaming with realistic Renovate log lines and deterministic
outcomes. When a real cluster is reachable and ``SIMULATE_K8S=false``, the
service uses the official `kubernetes` Python client to create real
``batch/v1 Job`` resources.

- **Port:** `3030`
- **Entry point:** `app.main:app` (uvicorn)
- **Version:** see `app/__init__.py`

---

## Run

### Prerequisites
- Python 3.10+ (tested on 3.12)
- `pip` (or `python -m pip`)
- `bun` (only used to run the npm-style `dev`/`start` scripts in
  `package.json` — these just invoke `python -m uvicorn`)

### Install dependencies

```bash
cd mini-services/renovate-operator
pip install -r requirements.txt
# If your system blocks system-wide installs, use --break-system-packages
# or create a venv:
#   python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
```

### Run in dev (with auto-reload)

```bash
cd mini-services/renovate-operator
bun run dev
# or directly:
python -m uvicorn app.main:app --host 0.0.0.0 --port 3030 --reload
```

### Run in production mode

```bash
bun run start
# or:
python -m uvicorn app.main:app --host 0.0.0.0 --port 3030
# or:
python index.py
```

### Background (for this sandbox)

```bash
cd mini-services/renovate-operator
nohup bun run dev > operator.log 2>&1 &
```

---

## Environment variables

| Variable              | Default                       | Description                                                              |
| --------------------- | ----------------------------- | ------------------------------------------------------------------------ |
| `PORT`                | `3030`                        | Port uvicorn binds to.                                                   |
| `SIMULATE_K8S`        | `true`                        | When `false`, try to use the real kubernetes client.                     |
| `TARGET_NAMESPACE`    | `renovate`                    | Kubernetes namespace for created Renovate jobs.                          |
| `SERVICE_ACCOUNT`     | `renovate-runner`             | ServiceAccount the Renovate pod runs as.                                 |
| `RENOVATE_IMAGE`      | `renovate/renovate:39`        | Container image used in real mode.                                       |
| `RENOVATE_PLATFORM`   | `bitbucket`                   | Renovate platform env (real mode only).                                  |
| `RENOVATE_ENDPOINT`   | `https://api.bitbucket.org/2.0/` | Renovate endpoint env (real mode only).                               |
| `LOG_LEVEL`           | `INFO`                        | Python logging level.                                                    |
| `HOST`                | `0.0.0.0`                     | Bind host when launched via `python index.py`.                           |
| `RELOAD`              | `false`                       | Enable uvicorn reload when launched via `python index.py`.               |

> If `SIMULATE_K8S=false` but neither in-cluster config nor a kubeconfig is
> available, the operator **automatically falls back to simulation** so it
> never hard-crashes. The `simulate` flag in `/healthz` and `/capabilities`
> reflects the *actual* active mode.

---

## Endpoints

All routes are JSON. CORS allows all origins for dev (the Next.js app calls
this service cross-origin through a gateway with `?XTransformPort=3030`).

### `GET /`
Service info + list of endpoints.

### `GET /healthz`
```json
{ "status": "ok", "simulate": true, "version": "1.0.0" }
```

### `GET /capabilities`
```json
{
  "simulate": true,
  "k8sAvailable": false,
  "renovateImage": "renovate/renovate:39",
  "namespace": "renovate"
}
```

### `POST /jobs` — create + start a Renovate job

Request body:
```json
{
  "jobId": "external-uuid",
  "repository": "workspace/repo-name",
  "baseBranch": "main",
  "dryRun": false,
  "trigger": "manual",
  "renovateConfig": { "enabled": true, "extends": ["config:recommended"] },
  "onboarding": { "prTitle": "...", "prBody": "...", "commitMessage": "..." },
  "renovateImage": "renovate/renovate:39",
  "tokenSecretRef": "bitbucket-token"
}
```

Response (201 Created):
```json
{
  "jobId": "external-uuid",
  "k8sJobName": "renovate-workspace-repo-name-a1b2c3d4",
  "status": "RUNNING",
  "podName": "renovate-workspace-repo-name-a1b2c3d4-pod"
}
```

Example:
```bash
curl -X POST http://localhost:3030/jobs \
  -H 'Content-Type: application/json' \
  -d '{
    "jobId":"test-1",
    "repository":"ws/repo",
    "baseBranch":"main",
    "dryRun":false,
    "trigger":"manual",
    "renovateConfig":{"enabled":true},
    "onboarding":{}
  }'
```

### `GET /jobs/{jobId}` — status + latest logs
```json
{
  "jobId": "test-1",
  "status": "SUCCESS",
  "logs": " INFO: Repository started ...\n...",
  "startedAt": "2025-01-01T12:00:00Z",
  "completedAt": "2025-01-01T12:00:06Z",
  "prCreated": true,
  "prUrl": "https://bitbucket.org/ws/repo/pull-requests/1234",
  "packagesUpdated": 3,
  "errorMessage": null,
  "durationMs": 6123,
  "k8sJobName": "renovate-ws-repo-a1b2c3d4",
  "podName": "renovate-ws-repo-a1b2c3d4-pod",
  "simulate": true
}
```

Example:
```bash
curl http://localhost:3030/jobs/test-1
```

### `POST /jobs/{jobId}/cancel` — cancel a running job
```json
{ "ok": true, "status": "CANCELLED" }
```

Example:
```bash
curl -X POST http://localhost:3030/jobs/test-1/cancel
```

### `GET /jobs/{jobId}/logs` — full log buffer as JSON
```json
{ "jobId": "test-1", "logs": "...", "status": "SUCCESS", "simulate": true }
```

Example:
```bash
curl http://localhost:3030/jobs/test-1/logs
```

### `POST /validate-config` — basic structural validation of a `renovate.json`
```json
{ "valid": true, "errors": [], "warnings": ["no `extends` key; ..."] }
```

Example:
```bash
curl -X POST http://localhost:3030/validate-config \
  -H 'Content-Type: application/json' \
  -d '{"enabled":true,"extends":["config:recommended"]}'
```

### `GET /reference-configs` — the operator's built-in reference configs
Returns the four reference onboarding list configs (`minimal`, `frontend`,
`backend-python`, `libraries`). Not required by the spec but useful for the
Next.js UI.

---

## Simulation behaviour

When `SIMULATE_K8S=true` (the default in dev), creating a job:

1. Generates a k8s-style name: `renovate-<sanitized-repo>-<short-uuid>`
2. Creates an in-memory `JobRecord` (keyed by `jobId`)
3. Spawns a background asyncio task that drives the job over ~6 seconds
4. Appends realistic Renovate log lines, e.g.:
   ```
    INFO: Repository started (repository=workspace/repo-name)
         "renovateVersion": "39.7.1"
    INFO: Dependency extraction complete (repository=workspace/repo-name)
    INFO: packageFiles with updates (repository=workspace/repo-name)
    INFO: Branch created (repository=workspace/repo-name, branch=renovate/npm-lodash)
    INFO: PR created (repository=workspace/repo-name, branch=renovate/npm-lodash, prTitle=chore(deps): update dependency lodash to v4.17.22)
    INFO: Repository finished (repository=workspace/repo-name) in 6.2s
   ```
5. Determines the outcome **deterministically** (seeded by `hash(jobId)`):
   - 85% success (70% of successes create a PR)
   - 10% failed (ran but something went wrong, e.g. branch out of date)
   - 5% error (could not run, e.g. auth failure)
6. On success with PR:
   - `prCreated=true`, `prUrl=https://bitbucket.org/<repo>/pull-requests/<n>`,
     `packagesUpdated` ∈ [1, 8]
7. Sets `completedAt` and `durationMs` when done.

Because the outcome is seeded by the `jobId`, re-querying the same `jobId`
after completion always returns the same final state.

## Real Kubernetes mode

When `SIMULATE_K8S=false` **and** a kubeconfig / in-cluster service account is
available, the operator:

- Builds a `batch/v1 Job` manifest with:
  - `metadata.name` = sanitized, `metadata.namespace` = `TARGET_NAMESPACE`
  - labels: `app=renovate`, `repository=<sanitized>`, `managed-by=renovate-operator`
  - `spec.backoffLimit=0`, `spec.ttlSecondsAfterFinished=86400`
  - `spec.template.spec.restartPolicy=Never`,
    `serviceAccountName=SERVICE_ACCOUNT`
  - container `renovate` with image `RENOVATE_IMAGE` and env:
    `RENOVATE_PLATFORM`, `RENOVATE_ENDPOINT`, `RENOVATE_REPOSITORIES`,
    `RENOVATE_BASE_BRANCHES`, `RENOVATE_CONFIG_FILE=/opt/renovate/config.json`,
    `LOG_FORMAT=text`, optional `RENOVATE_DRY_RUN=true`, and
    `RENOVATE_TOKEN` from `tokenSecretRef`
  - an `initContainer` (busybox) that materialises the inline
    `renovate.json` from a base64 arg into an `emptyDir` volume mounted at
    `/opt/renovate` — keeps the manifest self-contained (no per-repo ConfigMap
    needed).
- Creates the Job via `BatchV1Api().create_namespaced_job`.
- `GET /jobs/{id}` refreshes status + logs from the cluster.
- `POST /jobs/{id}/cancel` calls `delete_namespaced_job` (background cascade).

All real-k8s calls are wrapped in try/except so simulation is always a safe
fallback.

---

## Project layout

```
mini-services/renovate-operator/
  package.json
  requirements.txt
  README.md
  index.py                 # python index.py entry point
  app/
    __init__.py
    main.py                # FastAPI app + routes
    k8s.py                 # Job manager (real + simulated) + in-memory store
    renovate_config.py     # build_renovate_config + default_configs + validator
    simulator.py           # Simulated job execution + realistic logs
    models.py              # Pydantic v2 request/response models
```
