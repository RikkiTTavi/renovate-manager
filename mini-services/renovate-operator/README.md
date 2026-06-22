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
| `LOGS_PVC_MOUNT_PATH` | `/var/log/renovate`           | Where the operator expects the `renovate-logs` PVC to be mounted (real mode). |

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
  "namespace": "renovate",
  "metricsEnabled": true,
  "logsPvcMounted": false
}
```
`logsPvcMounted` is `true` when `LOGS_PVC_MOUNT_PATH` exists and is a directory
(see [PVC log handling](#pvc-log-handling) below). `metricsEnabled` is always
`true` — the `/metrics` endpoint is always available.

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

In **simulate** mode the buffer is whatever the simulator has produced. In
**real** k8s mode the operator resolves the logs in this order:

1. **PVC log file** at `${LOGS_PVC_MOUNT_PATH}/{jobId}.log` (or
   `{sanitized-k8s-job-name}.log` as a fallback) — see
   [PVC log handling](#pvc-log-handling).
2. **Kubernetes pod log stream** (via `CoreV1Api.read_namespaced_pod_log`).
3. **In-memory buffer** (whatever was cached when the job was created).

Example:
```bash
curl http://localhost:3030/jobs/test-1/logs
```

### `GET /jobs/{jobId}/logs/structured` — parsed Renovate log lines

Same source-resolution order as `/logs` (PVC → pod → in-memory), but each
line is parsed by `app/log_parser.py` into a structured object:

```json
{
  "jobId": "test-1",
  "source": "operator",
  "status": "SUCCESS",
  "simulate": true,
  "lines": [
    { "seq": 0, "ts": "2025-01-01T12:00:00.000Z", "level": "INFO",
      "message": "Repository started (repository=ws/repo)",
      "raw": " INFO: Repository started (repository=ws/repo)" },
    { "seq": 1, "ts": "2025-01-01T12:00:00.000Z", "level": "DEBUG",
      "message": "\"renovateVersion\": \"39.7.1\"",
      "raw": "      \"renovateVersion\": \"39.7.1\"" }
  ]
}
```

`source` is `"pvc"` when the text came from a PVC log file, otherwise
`"operator"` (in-memory buffer in simulate mode, or pod-log stream in real
mode). Parsing rules (renovate / bunyan-ish text format):

* ` INFO: <message>`, `DEBUG: <message>`, `ERROR: <message>`,
  ` WARN: <message>`, `WARNING:` (normalized to `WARN`), `FATAL:`,
  `TRACE:` → level + message captured from the line.
* A line starting with whitespace + a quoted JSON-ish key
  (`      "renovateVersion": "39.7.1"`) is classified as a `DEBUG`
  continuation with the raw line as the message.
* Any other non-empty line is classified as an `INFO` continuation.
* Empty lines are skipped so the `seq` counter stays dense.
* Timestamps: a quoted ISO-8601 timestamp
  (`"2024-01-02T03:04:05.123Z"`) or a `"time":"..."` field is extracted if
  present; otherwise the job start time is used; otherwise `utcnow()`.

Example:
```bash
curl http://localhost:3030/jobs/test-1/logs/structured | python3 -m json.tool
```

### `GET /metrics` — Prometheus text-format metrics

Prometheus text exposition (`Content-Type: text/plain; version=0.0.4;
charset=utf-8`). Scrape with curl, Prometheus, or any OpenTelemetry collector
that speaks the Prometheus text format.

```bash
curl http://localhost:3030/metrics
```

| Metric                                   | Type      | Labels          | Description                                                              |
| ---------------------------------------- | --------- | --------------- | ------------------------------------------------------------------------ |
| `renovate_operator_up`                   | gauge     | —               | `1` while the operator is up.                                            |
| `renovate_operator_simulate`             | gauge     | —               | `1` in simulation mode, `0` if real k8s.                                 |
| `renovate_k8s_available`                 | gauge     | —               | `1` if a real Kubernetes/OpenShift cluster is reachable.                 |
| `renovate_jobs_active`                   | gauge     | —               | Number of PENDING+RUNNING jobs in the in-memory store.                   |
| `renovate_jobs_total`                    | counter   | `status`        | Jobs that reached a terminal state, by `success\|failed\|cancelled`.     |
| `renovate_logs_lines_total`              | counter   | `level`         | Log lines emitted by the simulator, by `info\|warn\|error\|debug\|fatal\|other`. |
| `renovate_prs_created_total`             | counter   | —               | Total PRs created by simulated jobs.                                     |
| `renovate_packages_updated_total`        | counter   | —               | Total packages updated across simulated jobs.                            |
| `renovate_job_duration_seconds`          | histogram | —               | Duration (seconds) of completed SUCCESS / FAILED jobs. Buckets: `5, 10, 30, 60, 120, 300, 600, 1800, 3600, +Inf`. |

The operator uses a **dedicated** `CollectorRegistry` (not the
module-global default) so `uvicorn --reload` doesn't accumulate duplicate
metric registrations between reloads.

To scrape with Prometheus, add a scrape job like:

```yaml
scrape_configs:
  - job_name: renovate-operator
    static_configs:
      - targets: ["renovate-operator.renovate.svc:3030"]
    metrics_path: /metrics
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

## PVC log handling

In real-mode the operator prefers reading Renovate job logs from a
**PVC-mounted file** over streaming them from the Kubernetes pod log API.
This decouples log retrieval from pod lifetime (a job's pod may have already
been garbage-collected by the time someone opens the log viewer) and gives
the operator a stable, seek-able artifact.

### Environment variable

| Variable              | Default             | Description                                                  |
| --------------------- | ------------------- | ------------------------------------------------------------ |
| `LOGS_PVC_MOUNT_PATH` | `/var/log/renovate` | Where the operator expects the `renovate-logs` PVC to be mounted. |

`/capabilities.logsPvcMounted` is `true` when this path exists and is a
directory.

### File layout

The operator looks for a log file at, in order:

1. `${LOGS_PVC_MOUNT_PATH}/{jobId}.log` — the **primary** location. The
   Next.js app generates the `jobId` and passes it both to the operator
   (when creating the job) and to the renovate Job pod (via an env var or
   argument) so the pod can name its log file `<jobId>.log`.
2. `${LOGS_PVC_MOUNT_PATH}/{sanitized-k8s-job-name}.log` — a fallback for
   when only the k8s `Job` name (not the operator `jobId`) is known.
3. `${LOGS_PVC_MOUNT_PATH}/{sanitized-jobId}.log` — last-ditch.

The operator reads at most the **last 1 MiB** of the file (seeking to the end
and reading backwards) so a runaway log can't OOM the operator. Reads are
decoded utf-8 with `errors="replace"` so partial multi-byte sequences at the
seek boundary don't raise.

### OpenShift mounting notes

The OpenShift manifests in `openshift/` are responsible for the actual
mounting; this operator just expects to be able to read the path. The
recommended wiring is:

* Create a `PersistentVolumeClaim` named `renovate-logs` (RWO or RWX,
  depending on how many renovate Job pods may write concurrently).
* The **operator** Deployment mounts `renovate-logs` **read-only** at
  `/var/log/renovate` (set via `LOGS_PVC_MOUNT_PATH` if you change it).
* Each **Renovate Job** pod template mounts `renovate-logs` **read-write**
  at the same path and writes its log output to `<jobId>.log`. (Renovate
  itself can be pointed at the file via its `LOG_FILE` env var, or a small
  wrapper script can `tee` its stdout there.)

If the PVC isn't mounted, the operator silently falls back to the k8s pod
log API and then to the in-memory buffer — so simulation / dev environments
work without any PVC.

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
    main.py                # FastAPI app + routes (incl. /metrics, /logs/structured)
    k8s.py                 # Job manager (real + simulated) + in-memory store
    renovate_config.py     # build_renovate_config + default_configs + validator
                           #   + platform_endpoint_for helper (multi-provider)
    simulator.py           # Simulated job execution + realistic logs + metrics hooks
    log_parser.py          # Parse Renovate (bunyan-ish) text logs into {seq,ts,level,...}
    pvc_logs.py            # Read <jobId>.log from the mounted renovate-logs PVC
    metrics.py             # Dedicated CollectorRegistry + counters/gauges/histograms
    models.py              # Pydantic v2 request/response models
```

---

## Multi-provider support

The operator can target **Bitbucket**, **GitHub Enterprise**, and **GitLab
self-hosted** repositories — not just Bitbucket. Each `POST /jobs` request
optionally carries two extra fields so the operator can wire the right
`RENOVATE_PLATFORM` / `RENOVATE_ENDPOINT` into the Renovate Job it creates:

| Field       | Type   | Default      | Allowed / example                                                        |
| ----------- | ------ | ------------ | ------------------------------------------------------------------------ |
| `platform`  | string | `"bitbucket"` | `"bitbucket"` \| `"github"` \| `"gitlab"`                               |
| `endpoint`  | string | `null`       | The git platform's API URL, e.g. `https://api.bitbucket.org/2.0`, `https://github.example.com/api/v3`, `https://gitlab.example.com/api/v4` |

Both fields are optional with sensible defaults, so existing callers that
omit them keep working exactly as before (Bitbucket + the global default
endpoint).

### What the operator does with them

- In **real** k8s mode, the renovate container gets:
  - `RENOVATE_PLATFORM` = `platform` (lowercased), always set.
  - `RENOVATE_ENDPOINT` = `endpoint`, **only** set when provided (so we don't
    clobber renovate's per-platform defaults with a stale global value).
  - `RENOVATE_TOKEN` still comes from the same `tokenSecretRef` Secret
    (unchanged).
  - The same `platform` / `endpoint` are also injected into the mounted
    `config.json` (defensively — only if the caller's `renovateConfig` didn't
    already set them) so renovate picks them up even if env vars are ignored.
- In **simulation** mode the simulator emits a one-line
  `DEBUG: Using platform=… endpoint=…` log line near the start of every job
  so the multi-provider context is visible in the log viewer. The simulated
  PR URL also becomes platform-appropriate (`/pull/N` for GitHub,
  `/-/merge_requests/N` for GitLab, `/pull-requests/N` for Bitbucket).

### Token / Secret keys per platform

A single Secret (referenced by `tokenSecretRef`, e.g. `renovate-secrets`)
holds the platform credential under the **`token`** key — read into the
`RENOVATE_TOKEN` env var. Renovate reads `RENOVATE_TOKEN` for all platforms,
so you do **not** need separate `RENOVATE_GITHUB_TOKEN` /
`RENOVATE_GITLAB_TOKEN` env vars as long as `RENOVATE_TOKEN` is populated.

The token value should be:

| Platform | Credential type                                   | Required scope  |
| -------- | ------------------------------------------------- | --------------- |
| bitbucket | Bitbucket app password                           | `repository:write` (PRs) |
| github    | GitHub Personal Access Token (PAT)               | `repo`          |
| gitlab    | GitLab Personal Access Token (PAT)               | `api`           |

(If you prefer per-platform env var names, the renovate image also accepts
`RENOVATE_GITHUB_TOKEN` for GitHub and `RENOVATE_GITLAB_TOKEN` for GitLab —
just add them to the Secret and to the container env list manually.)

### Endpoint reference

| Platform | Endpoint                                             |
| -------- | ---------------------------------------------------- |
| bitbucket | `https://api.bitbucket.org/2.0`                     |
| github    | `https://<github-enterprise-host>/api/v3`           |
| gitlab    | `https://<gitlab-host>/api/v4`                      |

The operator also exposes a convenience helper —
`renovate_config.platform_endpoint_for(platform, github_url="", gitlab_url="")`
— that returns the API endpoint for a given platform. This is mostly for
validation/tooling; the Next.js app normally sends the resolved endpoint
explicitly in the request body.

### Example: GitHub Enterprise job

```bash
curl -X POST http://localhost:3030/jobs \
  -H 'Content-Type: application/json' \
  -d '{
    "jobId":"gh-portal-1",
    "repository":"acme/web-portal",
    "baseBranch":"main",
    "dryRun":false,
    "trigger":"manual",
    "renovateConfig":{"enabled":true},
    "onboarding":{},
    "platform":"github",
    "endpoint":"https://github.example.com/api/v3",
    "tokenSecretRef":"renovate-secrets"
  }'
```

### Example: GitLab self-hosted job

```bash
curl -X POST http://localhost:3030/jobs \
  -H 'Content-Type: application/json' \
  -d '{
    "jobId":"gl-payments-1",
    "repository":"acme/payments-api",
    "baseBranch":"main",
    "dryRun":false,
    "trigger":"manual",
    "renovateConfig":{"enabled":true},
    "onboarding":{},
    "platform":"gitlab",
    "endpoint":"https://gitlab.example.com/api/v4",
    "tokenSecretRef":"renovate-secrets"
  }'
```

### `/capabilities`

The `/capabilities` endpoint now also returns a `supportedPlatforms` array
(`["bitbucket", "github", "gitlab"]`) so the Next.js UI can render a
platform picker without hardcoding the list.
