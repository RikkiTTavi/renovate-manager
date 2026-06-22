/**
 * Client for the Python Renovate operator mini-service (port 3030).
 * Requests go through the Caddy gateway using ?XTransformPort=3030.
 *
 * On the server (API routes) we call the operator directly over localhost:3030.
 */

const OPERATOR_BASE =
  process.env.OPERATOR_URL || 'http://localhost:3030'

export interface OperatorJobRequest {
  jobId: string
  repository: string
  baseBranch: string
  dryRun: boolean
  trigger: string
  renovateConfig: Record<string, unknown>
  onboarding?: {
    prTitle?: string | null
    prBody?: string | null
    commitMessage?: string | null
  }
  renovateImage?: string
  /** git platform: bitbucket | github | gitlab (default bitbucket) */
  platform?: string
  /** platform API endpoint, e.g. https://github.example.com/api/v3 */
  endpoint?: string
}

export interface OperatorJobStatus {
  jobId: string
  status: 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'CANCELLED'
  logs: string
  startedAt?: string | null
  completedAt?: string | null
  prCreated?: boolean
  prUrl?: string | null
  packagesUpdated?: number
  errorMessage?: string | null
  durationMs?: number | null
}

async function opFetch(path: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 15000)
  try {
    return await fetch(`${OPERATOR_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    })
  } finally {
    clearTimeout(t)
  }
}

/** Thrown when the operator returns 404 for a job it no longer tracks
 * (e.g. after an operator restart). Callers should reconcile the DB job. */
export class OperatorJobNotFoundError extends Error {
  jobId: string
  constructor(jobId: string) {
    super(`Operator has no record of job ${jobId} (it may have restarted)`)
    this.name = 'OperatorJobNotFoundError'
    this.jobId = jobId
  }
}

/** Read the JSON body and convert 404 responses into OperatorJobNotFoundError. */
async function opJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await opFetch(path, init)
  if (res.status === 404) {
    // Try to extract the jobId from the path /jobs/<id>/...
    const m = path.match(/^\/jobs\/([^/]+)/)
    throw new OperatorJobNotFoundError(decodeURIComponent(m?.[1] || ''))
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText)
    throw new Error(`Operator ${path} failed: ${res.status} ${txt}`)
  }
  return res.json() as Promise<T>
}

export async function createOperatorJob(req: OperatorJobRequest): Promise<OperatorJobStatus> {
  const res = await opFetch('/jobs', {
    method: 'POST',
    body: JSON.stringify(req),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText)
    throw new Error(`Operator create job failed: ${res.status} ${txt}`)
  }
  return res.json()
}

export async function getOperatorJob(jobId: string): Promise<OperatorJobStatus> {
  return opJson<OperatorJobStatus>(`/jobs/${encodeURIComponent(jobId)}`)
}

export async function cancelOperatorJob(jobId: string): Promise<void> {
  const res = await opFetch(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' })
  if (!res.ok) throw new Error(`Operator cancel job failed: ${res.status}`)
}

export async function validateOperatorConfig(config: Record<string, unknown>): Promise<{
  valid: boolean
  errors: string[]
  warnings: string[]
}> {
  const res = await opFetch('/validate-config', {
    method: 'POST',
    body: JSON.stringify(config),
  })
  if (!res.ok) throw new Error(`Operator validate failed: ${res.status}`)
  return res.json()
}

export async function operatorHealth(): Promise<{
  status: string
  simulate: boolean
  version: string
}> {
  const res = await opFetch('/healthz')
  if (!res.ok) throw new Error(`Operator health failed: ${res.status}`)
  return res.json()
}

export async function operatorCapabilities(): Promise<{
  simulate: boolean
  k8sAvailable: boolean
  renovateImage: string
  namespace: string
  metricsEnabled: boolean
  logsPvcMounted: boolean
}> {
  const res = await opFetch('/capabilities')
  if (!res.ok) throw new Error(`Operator capabilities failed: ${res.status}`)
  return res.json()
}

export interface OperatorLogLine {
  seq: number
  ts: string
  level: string // INFO|WARN|ERROR|DEBUG|FATAL|TRACE|OTHER
  message: string
  raw?: string
}

export interface OperatorStructuredLogs {
  jobId: string
  source: 'operator' | 'pvc'
  lines: OperatorLogLine[]
  status?: string
  simulate?: boolean
}

export async function getOperatorStructuredLogs(jobId: string): Promise<OperatorStructuredLogs> {
  return opJson<OperatorStructuredLogs>(`/jobs/${encodeURIComponent(jobId)}/logs/structured`)
}

/** Fetch the operator's Prometheus exposition as raw text. */
export async function getOperatorMetrics(): Promise<string> {
  const res = await opFetch('/metrics', { headers: { Accept: 'text/plain' } })
  if (!res.ok) throw new Error(`Operator metrics failed: ${res.status}`)
  return res.text()
}
