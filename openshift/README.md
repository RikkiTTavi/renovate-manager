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

### 3. Apply RBAC, ConfigMaps, PVC

```bash
oc apply -f openshift/01-rbac.yaml
oc apply -f openshift/02-configmap.yaml
oc apply -f openshift/06-pvc.yaml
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

### 6. Verify

```bash
oc get pods -n renovate
oc get pods -n renovate-jobs
oc get route renovate-web -n renovate
oc logs deploy/renovate-web -n renovate
oc logs deploy/renovate-operator -n renovate

# Hit the operator's health endpoint from inside the cluster:
oc exec deploy/renovate-web -n renovate -- \
  curl -s http://renovate-operator.renovate.svc:3030/healthz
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
