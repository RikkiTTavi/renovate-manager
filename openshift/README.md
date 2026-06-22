# Renovate Operator — OpenShift Deployment

OpenShift manifests + Dockerfiles for the Renovate Operator platform
(a Python + Next.js reimplementation of the spirit of
[mogenius/renovate-operator](https://github.com/mogenius/renovate-operator)).

## Project layout

```
openshift/
├── Dockerfile.web                     # Next.js 16 web app image (port 3000)
├── Dockerfile.operator                # Python FastAPI operator image (port 3030)
├── 00-namespace.yaml                  # ProjectRequest `renovate` + Namespace `renovate-jobs`
├── 01-rbac.yaml                       # ServiceAccounts, Role, RoleBinding
├── 02-configmap.yaml                  # Non-secret config for operator + web
├── 03-secret.yaml.example             # Template for `renovate-secrets` Secret
├── 04-web-deployment.yaml             # Web Deployment + Service + Route
├── 05-operator-deployment.yaml        # Operator Deployment + Service
├── 06-pvc.yaml                        # PVC for the web app's SQLite DB
├── 07-renovate-job-template.yaml      # REFERENCE: the Job the operator creates
├── 08-servicemonitor.yaml             # ServiceMonitor for Prometheus Operator
├── 09-logs-pvc.yaml                   # `renovate-logs` PVC (one per namespace)
├── README.md                          # this file
└── .gitignore
```

## Architecture in one paragraph

The Next.js web app (`renovate-web`, port 3000) is the user-facing UI + API.
It talks to the Python FastAPI operator (`renovate-operator`, port 3030) over
the in-cluster service `http://renovate-operator.renovate.svc:3030`. The
operator, running with service account `renovate-operator` in the `renovate`
namespace, is granted RBAC to create/get/list/watch/delete `jobs`,
`configmaps`, `secrets`, and `pods`/`pods/log` in the **`renovate-jobs`**
namespace. When a user triggers a run, the operator creates a `batch/v1 Job`
in `renovate-jobs`; that Job's pod uses the `renovate-runner` service account
and the public `renovate/renovate:39` image, mounts the `RENOVATE_TOKEN` from
a Secret, and exits after Renovate opens (or skips) PRs. The Job is
auto-deleted 24h later via `ttlSecondsAfterFinished`.

```
                        ┌──────────────────────────────┐
                        │   namespace: renovate        │
  user ──https──► Route │  ┌────────────┐              │
                        │  │ renovate-  │   internal   │  ┌──────────────┐
                        │  │ web (3000) │ ──http──────► │  │renovate-     │
                        │  └────────────┘   svc DNS    │  │operator(3030)│
                        │  PVC /data (SQLite)          │  └──────┬───────┘
                        └──────────────────────────────┘         │ RBAC
                                                                  │ (Role)
                        ┌──────────────────────────────┐         ▼
                        │   namespace: renovate-jobs   │  creates Job
                        │  ┌──────────────────────┐    │
                        │  │ Job (renovate/39)    │◄───┘
                        │  │ SA: renovate-runner  │
                        │  └──────────────────────┘
                        └──────────────────────────────┘
```

## Prerequisites

1. **OpenShift 4.11+** cluster with `oc` CLI logged in
   (`oc login ...`).
2. **Bitbucket OAuth consumer** for the web app login flow:
   - Name: Renovate Operator
   - Callback URL: `https://<route-host>/api/auth/callback/credentials`
     (or whichever next-auth provider you configured)
   - Scopes: `repository:read`, `repository:write`, `pullrequest:write`
3. **Renovate token** — a Bitbucket **app password** (or repository access
   token) Renovate itself uses to clone repos and open PRs. Needs at least
   `repository:read`, `repository:write`, `pullrequest:write`.
4. **Python 3.12 + Node 20** locally if you want to build the images off-cluster.
5. **A storage class** for the PVC (OpenShift ships a default; you usually
   don't need to do anything).

## Step-by-step deploy

The manifests are plain OpenShift YAML — no kustomize, no helm. Just `oc apply`.

### 1. Create the namespaces

```bash
oc apply -f openshift/00-namespace.yaml
```

(Or, equivalently: `oc new-project renovate` and
`oc create namespace renovate-jobs`.)

### 2. Create the Secret

Copy the example and fill in real values:

```bash
cp openshift/03-secret.yaml.example openshift/03-secret.yaml
$EDITOR openshift/03-secret.yaml
oc apply -f openshift/03-secret.yaml -n renovate
```

> `03-secret.yaml` is in `.gitignore` so you won't accidentally commit it.

Alternatively, use `oc create secret` directly (values never touch disk):

```bash
oc create secret generic renovate-secrets -n renovate \
  --from-literal=BITBUCKET_OAUTH_CLIENT_ID='<client-id>' \
  --from-literal=BITBUCKET_OAUTH_CLIENT_SECRET='<client-secret>' \
  --from-literal=RENOVATE_TOKEN='<bitbucket-app-password>' \
  --from-literal=DATABASE_URL='file:/data/custom.db' \
  --from-literal=NEXTAUTH_SECRET="$(openssl rand -base64 32)" \
  --from-literal=NEXTAUTH_URL='https://renovate-web-renovate.apps.example.com'
```

> If the operator creates Jobs in `renovate-jobs`, those Jobs need
> `RENOVATE_TOKEN` available **in the `renovate-jobs` namespace**. Either
> (a) duplicate the secret there:
> ```bash
> oc get secret renovate-secrets -n renovate -o yaml | \
>   sed 's/namespace: renovate/namespace: renovate-jobs/' | oc apply -f -
> ```
> or (b) let the operator create a per-run Secret in `renovate-jobs` (the
> operator's RBAC in `01-rbac.yaml` allows `create` on secrets — extend the
> `secrets` verbs list if you choose this path; currently it only allows
> `get/list/watch`).

### 3. Apply RBAC, ConfigMaps, PVCs

```bash
oc apply -f openshift/01-rbac.yaml
oc apply -f openshift/02-configmap.yaml
oc apply -f openshift/06-pvc.yaml      # web app SQLite PVC
oc apply -f openshift/09-logs-pvc.yaml # shared renovate logs PVC (one per ns)
```

### 4. Build the images

#### Option A — Build inside OpenShift (recommended)

```bash
# Web image
oc new-build --name renovate-web --binary --strategy docker -n renovate
oc start-build renovate-web --from-dir . -n renovate

# Operator image
oc new-build --name renovate-operator --binary --strategy docker -n renovate
oc start-build renovate-operator --from-dir . -n renovate
```

The image references in `04-web-deployment.yaml` and
`05-operator-deployment.yaml` already point at
`image-registry.openshift-image-registry.svc:5000/renovate/renovate-web:latest`
and `.../renovate-operator:latest`, which is exactly what `oc new-build`
produces.

#### Option B — Build off-cluster and push to a registry

```bash
# Build
docker build -t quay.io/<org>/renovate-web:latest -f openshift/Dockerfile.web .
docker build -t quay.io/<org>/renovate-operator:latest -f openshift/Dockerfile.operator .

# Push
docker push quay.io/<org>/renovate-web:latest
docker push quay.io/<org>/renovate-operator:latest
```

Then edit `04-web-deployment.yaml` and `05-operator-deployment.yaml` to
replace the `image:` with your registry path. If your registry is private,
create an `imagePullSecret` and add `imagePullSecrets:` to the pod spec.

### 5. Apply deployments, services, routes

```bash
oc apply -f openshift/04-web-deployment.yaml
oc apply -f openshift/05-operator-deployment.yaml
```

### 6. Apply the ServiceMonitor (optional — requires Prometheus Operator)

```bash
oc apply -f openshift/08-servicemonitor.yaml
```

This requires OpenShift **user-workload monitoring** to be enabled (see the
`## Observability` section below for the cluster config and a standalone
Prometheus fallback). Applying the file is harmless even if you don't have
the Prometheus Operator — it just won't be reconciled by anything.

### 7. Verify

```bash
oc get pods -n renovate
oc get pods -n renovate-jobs
oc get route renovate-web -n renovate
oc logs deploy/renovate-web -n renovate
oc logs deploy/renovate-operator -n renovate

# Hit the operator's health endpoint from inside the cluster:
oc exec deploy/renovate-web -n renovate -- \
  curl -s http://renovate-operator.renovate.svc:3030/healthz

# Check the operator's /metrics endpoint (Prometheus exposition):
oc exec deploy/renovate-web -n renovate -- \
  curl -s http://renovate-operator.renovate.svc:3030/metrics | head -20

# Check the web app's /api/metrics endpoint:
oc exec deploy/renovate-web -n renovate -- \
  curl -s http://renovate-web.renovate.svc:3000/api/metrics | head -20

# Confirm both PVCs are bound:
oc get pvc renovate-logs -n renovate
oc get pvc renovate-logs -n renovate-jobs
```

The operator should return something like:

```json
{"status":"ok","simulate":false,"version":"1.0.0","k8sAvailable":true,"namespace":"renovate"}
```

### One-shot apply (after the secret exists)

Once `03-secret.yaml` is filled in, you can apply everything in one go:

```bash
oc apply -f openshift/ -n renovate
```

(`07-renovate-job-template.yaml` is entirely wrapped in `#` comments, so it's
a no-op for `oc apply` — it's reference documentation only.)

## How the web app talks to the operator

The web pod reads `OPERATOR_URL=http://renovate-operator.renovate.svc:3030`
from the `renovate-web-config` ConfigMap (and also as an explicit `env:`
override in the Deployment for clarity). The Next.js API routes call this URL
directly — no sidecar, no gateway. The DNS name
`renovate-operator.renovate.svc` is the standard Kubernetes service FQDN and
resolves to the operator Service's ClusterIP.

## How Renovate jobs run

1. **Web → Operator**: User clicks "Run" in the UI. Next.js API route sends a
   `POST /jobs` with the full job spec (repo, onboarding list config,
   optional base branches, dry-run flag) to the operator.
2. **Operator → Kubernetes API**: The operator pod runs as SA
   `renovate-operator` in `renovate`. Its `Role`/`RoleBinding` in
   `renovate-jobs` lets it create `batch/v1 Job` resources there. The
   operator builds the Job manifest (see `07-renovate-job-template.yaml`)
   with labels, `backoffLimit: 0`, `ttlSecondsAfterFinished: 86400`,
   `restartPolicy: Never`, and `serviceAccountName: renovate-runner`.
3. **Job pod runs**: The renovate container uses `renovate/renovate:39`,
   reads `RENOVATE_TOKEN` from a Secret, and runs. The config.json is
   delivered either via an initContainer-decoded base64 blob on an `emptyDir`
   (default in `app/k8s.py`) or via a per-run ConfigMap.
4. **Operator reports back**: `GET /jobs/{jobId}`, `GET /jobs/{jobId}/logs`,
   `POST /jobs/{jobId}/cancel` proxy to the cluster.
5. **Cleanup**: 24h after completion, the Job (and its pod) is auto-deleted
   by `ttlSecondsAfterFinished`.

## Scaling notes

- **Web app**: `replicas: 2` in the Deployment for rolling updates. If you
  keep SQLite on the PVC (RWO), only one replica can mount it — either drop
  to `replicas: 1`, switch the PVC to RWX, or move the DB to Postgres.
- **Operator**: `replicas: 1` is enough — it's stateless and idempotent. If
  you scale up, the in-memory simulator's job store won't be shared, so use
  real mode (`SIMULATE_K8S=false`) where state lives in the cluster.
- **Renovate Jobs**: there's no central queue; concurrency is whatever the
  cluster can schedule. If you need rate-limiting, do it in the operator
  (`app/k8s.py`) before creating the Job.

## Security notes

- **SCC**: Both pods rely on OpenShift's default `restricted` SCC, which
  assigns a **random non-root UID** and a matching `fsGroup`. We deliberately
  do NOT hardcode `runAsUser: 1001` in the pod specs — only
  `runAsNonRoot: true` and `seccompProfile: RuntimeDefault`. The Dockerfiles
  `chown` their app directories to UID 1001 for off-cluster docker runs; in
  OpenShift the cluster-assigned UID will own the writable volumes (via
  fsGroup) so this doesn't matter.
- **No `anyuid` SCC** is required. If a pod gets stuck in `CreateContainerConfigError`
  complaining about a fixed UID, check that you haven't added
  `runAsUser: <number>` to the pod spec.
- **Secrets**: `renovate-secrets` is mounted via `envFrom` into both pods.
  Only the operator needs `RENOVATE_TOKEN`; the web app needs
  `BITBUCKET_OAUTH_*`, `DATABASE_URL`, and `NEXTAUTH_*`. Splitting into two
  secrets is a future hardening step.
- **RBAC scope**: The operator's Role is namespace-scoped to `renovate-jobs`
  only. There is no ClusterRole/ClusterRoleBinding.
- **Image provenance**: Pin `renovate/renovate:39` (or a digest) rather than
  `:latest` in production. Same for your own images.
- **TLS**: The Route uses edge termination, so traffic from the OpenShift
  router to the web pod is plain HTTP. The web pod never sees the client's
  real TLS cert. `insecureEdgeTerminationPolicy: Redirect` forces HTTPS.
- **Bitbucket token rotation**: rotate `RENOVATE_TOKEN` by updating the
  Secret — `oc set data secret/renovate-secrets -n renovate
  --from-literal=RENOVATE_TOKEN=...` — and restart the operator pod
  (`oc rollout restart deploy/renovate-operator -n renovate`). The next Job
  the operator creates will pick up the new value (Jobs already in flight
  keep the old value until they exit).

## Troubleshooting

| Symptom | Check |
|---|---|
| Web pod `CrashLoopBackOff` | `oc logs deploy/renovate-web`; usually missing `NEXTAUTH_SECRET` or `DATABASE_URL` |
| Operator `CrashLoopBackOff` | `oc logs deploy/renovate-operator`; check `SIMULATE_K8S` and SA token |
| `POST /jobs` returns 500 | Operator can't reach the K8s API. Verify `oc get rolebinding -n renovate-jobs` and the SA |
| Job stuck in `Pending` | `oc describe job <name> -n renovate-jobs`; usually SCC or image pull |
| Renovate can't clone repo | `RENOVATE_TOKEN` is wrong or lacks scopes; check Job logs |
| Route 503 | Service selector mismatch, or web pod not Ready |

## Plain `oc` experience (no kustomize, no helm)

This directory is intentionally free of `kustomization.yaml`. The numeric
prefixes (`00-`, `01-`, ...) make `oc apply -f openshift/` apply in a sane
order (though Kubernetes itself doesn't guarantee ordering — for safety apply
secrets and PVCs before deployments). If you later want kustomize, drop a
`kustomization.yaml` next to these files; nothing here prevents that.

## Observability

Both services expose Prometheus-format metrics:

| Service            | Port | Path           | Source                                               |
|---|---|---|---|
| `renovate-operator` | 3030 | `/metrics`     | Python operator (`mini-services/renovate-operator/app/metrics.py`) |
| `renovate-web`      | 3000 | `/api/metrics` | Next.js web app                                      |

Both are configured via `METRICS_ENABLED=true` in their respective ConfigMaps
(see `02-configmap.yaml`). Setting it to `false` disables the endpoint.

### ServiceMonitor

`08-servicemonitor.yaml` declares a single `ServiceMonitor` named
`renovate-metrics` with two endpoints (one per service, both on the named
Service port `http`). The ServiceMonitor lives in the `renovate` namespace
and uses `namespaceSelector.matchNames: ["renovate"]`.

### Enabling scraping on OpenShift

The ServiceMonitor CRD is reconciled by the **Prometheus Operator**. On
OpenShift this means you must enable **user-workload monitoring** so a
dedicated Prometheus instance (in `openshift-user-workload-monitoring`)
picks up ServiceMonitors from user namespaces. As a cluster admin:

```bash
oc edit configmap cluster-monitoring-config -n openshift-monitoring
```

Add (or merge):

```yaml
data:
  config.yaml: |
    enableUserWorkload: true
```

Within a minute or two the user-workload Prometheus pods appear:

```bash
oc get pods -n openshift-user-workload-monitoring
```

The Prometheus Operator in that namespace watches for `ServiceMonitor`
resources in user namespaces (like `renovate`) and adds the corresponding
scrape targets automatically. No `Prometheus` CR is needed in the user
namespace — OpenShift's user-workload monitoring handles that for you.

> Note: enabling user-workload monitoring is **NOT** the same as the
> `openshift.io/node-selector` annotation. The annotation controls pod
> placement; it has nothing to do with metrics scraping. The real
> requirement is the cluster-monitoring-config change above (or installing
> the Prometheus Operator yourself).

### Standalone Prometheus (no Operator)

If you run a plain Prometheus (no Prometheus Operator), skip the
ServiceMonitor and add this to your `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: renovate-operator
    metrics_path: /metrics
    static_configs:
      - targets: ["renovate-operator.renovate.svc:3030"]
  - job_name: renovate-web
    metrics_path: /api/metrics
    static_configs:
      - targets: ["renovate-web.renovate.svc:3000"]
```

### Operator metrics exposed

The Python operator (`app/metrics.py`) registers these on a dedicated
`CollectorRegistry` (so `uvicorn --reload` doesn't double-register):

| Metric                                | Type      | Labels              | Description                                  |
|---|---|---|---|
| `renovate_operator_up`                | Gauge     | —                   | 1 while the operator process is alive.       |
| `renovate_operator_simulate`          | Gauge     | —                   | 1 in simulate mode, 0 in real-k8s mode.      |
| `renovate_k8s_available`              | Gauge     | —                   | 1 if the in-cluster SA token works.          |
| `renovate_jobs_active`                | Gauge     | —                   | Currently RUNNING + PENDING jobs.            |
| `renovate_jobs_total`                 | Counter   | `status`            | success / failed / cancelled job count.      |
| `renovate_logs_lines_total`           | Counter   | `level`             | info / warn / error / debug / fatal / other. |
| `renovate_prs_created_total`          | Counter   | —                   | PRs opened by Renovate.                      |
| `renovate_packages_updated_total`     | Counter   | —                   | Packages updated across all runs.            |
| `renovate_job_duration_seconds`       | Histogram | —                   | Job wall-clock duration (SUCCESS/FAILED).    |

The web app exposes a smaller set focused on the autodiscover filter
(e.g. `renovate_repositories_total{active="true"}`). See the Next.js API
route `src/app/api/metrics/route.ts` for the exact exposition.

### Example PromQL queries

```promql
# Successful jobs per second (rate over 5m)
rate(renovate_jobs_total{status="success"}[5m])

# Currently running jobs
renovate_jobs_active

# p95 job duration in seconds
histogram_quantile(0.95, sum(rate(renovate_job_duration_seconds_bucket[5m])) by (le))

# Log lines per second, broken down by level
sum by (level) (rate(renovate_logs_lines_total[5m]))

# Active repos in the autodiscover filter (web metric)
renovate_repositories_total{active="true"}
```

### Linking to your Prometheus / Grafana from the UI

Setting `PROMETHEUS_URL` and `GRAFANA_URL` in `renovate-web-config`
(see `02-configmap.yaml`) makes the web dashboard render deep links to
those tools so operators can jump from a metric to the underlying query.

## Log handling

Renovate jobs produce logs in two ways:

1. **stdout** — captured by the container runtime, accessible via
   `oc logs job/<name> -n renovate-jobs` and proxied by the operator's
   `GET /jobs/{jobId}/logs` endpoint (which falls back to the k8s pod-log
   API when the PVC isn't mounted).
2. **PVC file** (optional) — when the Job pod's `LOG_FILE` env points at
   `/var/log/renovate/<jobId>.log`, the renovate entrypoint tees stdout to
   that file on the shared `renovate-logs` PVC. This survives Job
   auto-deletion (`ttlSecondsAfterFinished: 86400`), so you can still read
   a finished Job's logs 24h+ after the pod is gone.

### The `renovate-logs` PVC

Because Kubernetes **does not allow cross-namespace PVC mounts**, the file
`09-logs-pvc.yaml` creates **two** PVCs with the same name `renovate-logs`:

| Namespace         | Mounted by                          | Mode | Purpose                                          |
|---|---|---|---|
| `renovate-jobs`   | each Renovate Job pod               | RW   | The Job writes `/var/log/renovate/<jobId>.log`.  |
| `renovate`        | the `renovate-operator` Deployment  | RO   | The operator reads `<jobId>.log` to serve logs.  |

Both PVCs use `accessModes: [ReadWriteMany]` (5 GiB each) so multiple Job
pods can write concurrently and the operator can read them in parallel.

> **Storage-class caveat**: ReadWriteMany requires a shared-file storage
> class (NFS, CephFS, AWS EFS, Azure Files, GCP Filestore). OpenShift's
> default block storage (EBS gp2/gp3-csi) does NOT support RWM. If your
> cluster has no RWM storage class, either:
>   (a) switch both PVCs to `ReadWriteOnce` and move the operator Deployment
>       into the `renovate-jobs` namespace so it can mount the same PVC;
>   (b) provision a shared-file storage class and set `storageClassName`
>       in `09-logs-pvc.yaml`; or
>   (c) skip the PVC log path entirely — the operator's `pvc_logs.py` falls
>       back to the k8s pod-log API transparently.

For the operator to actually see what the Jobs wrote, both PVCs MUST back
the same physical share — that's only achievable with a RWX storage class.

### How the operator finds a Job's log file

The Python helper `mini-services/renovate-operator/app/pvc_logs.py` looks
up the log file in this order (at the operator's read-only mount
`/var/log/renovate`):

1. `<jobId>.log`
2. `<sanitized(k8sJobName)>.log`
3. `<k8sJobName>.log`
4. `<sanitized(jobId)>.log`

It reads at most the **last 1 MiB** of the file (seek-then-readline to
drop the partial first line) so a runaway log can't OOM the operator. The
operator's `GET /jobs/{jobId}/logs` and `GET /jobs/{jobId}/logs/structured`
both use this helper first in real mode, then fall back to pod logs, then
to the in-memory simulator buffer.

### Retention

There's no built-in retention cron in this repo — once you've been running
a while, the PVC will fill up. Two options:

- Set `LOG_RETENTION_DAYS=30` on the operator Deployment (env var, read by
  a future retention cron you run as a `CronJob` in the `renovate-jobs`
  namespace — the operator's RBAC already covers ConfigMaps and Jobs so you
  can extend it to delete old log files via a `Job` that mounts the PVC).
- Rotate the PVC: snapshot → new PVC → delete old. Out of scope here.

### Web UI

The web app's **Jobs → detail** view streams structured logs (parsed into
`{seq, ts, level, message, raw}`) via `GET /jobs/{jobId}/logs/structured`.
The "Logs" tab in the UI calls this endpoint and renders a coloured
terminal-style view. Logs come from the PVC (real mode) or the in-memory
simulator (simulate mode) — transparent to the UI.
