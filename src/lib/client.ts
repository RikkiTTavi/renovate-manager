/**
 * Client-side fetch helpers + shared types mirroring the API.
 */
import type { Role } from './rbac'

export type JobStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'CANCELLED'

export interface SessionUser {
  id: string
  username: string
  displayName: string
  email: string | null
  avatarUrl: string | null
  role: Role
  groups: string[]
  provider: string
}

export interface OnboardingList {
  id: string
  name: string
  slug: string
  description: string | null
  color: string
  prTitle: string | null
  prBody: string | null
  commitMessage: string | null
  isDefault: boolean
  renovateConfig: Record<string, unknown>
  repositoryCount?: number
  createdAt: string
  updatedAt: string
}

export interface Repository {
  id: string
  fullName: string
  project: string | null
  provider: string
  baseBranch: string
  active: boolean
  onboarded: boolean
  onboardingList: { id: string; name: string; slug: string; color: string } | null
  renovateConfig: Record<string, unknown> | null
  addedBy: { username: string; displayName: string } | null
  addedAt: string
  lastJobAt: string | null
  lastJobStatus: JobStatus | null
  lastPrUrl: string | null
}

export interface Job {
  id: string
  repositoryId: string
  status: JobStatus
  trigger: string
  dryRun: boolean
  prCreated: boolean
  prUrl: string | null
  packagesUpdated: number
  branch: string | null
  logs: string
  errorMessage: string | null
  durationMs: number | null
  renovateVersion: string | null
  configSnapshot: Record<string, unknown> | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
  repository?: { id: string; fullName: string }
  triggeredBy?: { id: string; username: string; displayName: string } | null
}

export interface AuditLog {
  id: string
  action: string
  targetType: string
  targetId: string | null
  targetLabel: string | null
  details: Record<string, unknown>
  user: { username: string; displayName: string } | null
  createdAt: string
}

export interface Settings {
  id: string
  bitbucketWorkspace: string
  adminGroup: string
  operationsGroup: string
  renovateImage: string
  renovateSchedule: string
  dryRunDefault: boolean
  targetNamespace: string
  serviceAccount: string
  gitPlatform: string
  // Log handling
  logsPvc: string
  logsPvcMountPath: string
  logRetentionDays: number
  // Observability
  prometheusUrl: string
  grafanaUrl: string
  // SAML / SSO
  samlEnabled: boolean
  samlIssuer: string
  samlEntryPoint: string
  samlCert: string
  samlIdpEntityId: string
  samlGroupsAttribute: string
  samlAdminGroups: string
  samlOperationsGroups: string
  samlWantAssertionsSigned: boolean
  // GitHub Enterprise
  githubEnabled: boolean
  githubUrl: string
  githubClientId: string
  githubClientSecret: string
  githubOrg: string
  githubAdminGroups: string
  githubOperationsGroups: string
  // GitLab self-hosted
  gitlabEnabled: boolean
  gitlabUrl: string
  gitlabClientId: string
  gitlabClientSecret: string
  gitlabAdminGroups: string
  gitlabOperationsGroups: string
  // AI Assistant (OpenAI-compatible)
  aiEnabled: boolean
  aiBaseUrl: string
  aiApiKey: string
  aiModel: string
}

export interface AuthProviders {
  bitbucket: { enabled: boolean; label: string; configured: boolean }
  github: { enabled: boolean; label: string; configured: boolean; url: string }
  gitlab: { enabled: boolean; label: string; configured: boolean; url: string }
  saml: { enabled: boolean; label: string; configured: boolean; issuer: string }
}

export type ProviderId = 'bitbucket' | 'github' | 'gitlab' | 'saml'

export interface VisibleProvider {
  id: ProviderId
  enabled: boolean
  label: string
  configured: boolean
  url?: string
  issuer?: string
  visible: true
}

export interface ProvidersResponse {
  providers: AuthProviders
  visible: VisibleProvider[]
  autoLoginReader: boolean
  autoLoginReaderUsername: string
  configLoaded: boolean
  configPath: string
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'FATAL' | 'TRACE' | 'OTHER'

export interface LogLine {
  id: string
  jobId: string
  seq: number
  ts: string
  level: LogLevel
  message: string
  raw: string | null
  job: {
    id: string
    status: JobStatus
    repository: { id: string; fullName: string } | null
  } | null
}

export interface LogsResult {
  lines: LogLine[]
  levelCounts: Record<string, number>
  total: number
  truncated: boolean
  limit: number
}

export interface MetricsSummary {
  operator: {
    up: boolean
    simulate: boolean | null
    k8sAvailable: boolean | null
    metricsEnabled: boolean | null
    logsPvcMounted: boolean | null
    renovateImage: string | null
    namespace: string | null
  }
  gauges: {
    totalRepos: number
    activeRepos: number
    totalLists: number
    totalUsers: number
    totalJobs: number
    runningJobs: number
    totalLogLines: number
    jobs24h: number
    success24h: number
    failed24h: number
    successRate: number
    avgDurationMs: number
    p95DurationMs: number
    packagesUpdated14d: number
    prsCreated14d: number
  }
  breakdowns: {
    jobsByStatus: Record<string, number>
    usersByRole: Record<string, number>
    logLinesByLevel: Record<string, number>
  }
  trend: {
    days: Array<{ date: string; success: number; failed: number; cancelled: number; running: number; total: number }>
  }
  endpoints: {
    operatorMetrics: string
    webMetrics: string
  }
}

export interface DashboardData {
  stats: {
    totalRepos: number
    activeRepos: number
    onboardedRepos: number
    onboardingLists: number
    runningJobs: number
    totalJobs: number
    failedJobs24h: number
    successJobs24h: number
  }
  recentJobs: Array<{
    id: string
    status: JobStatus
    trigger: string
    dryRun: boolean
    prCreated: boolean
    prUrl: string | null
    packagesUpdated: number
    repository: string | null
    triggeredBy: string | null
    createdAt: string
    completedAt: string | null
    durationMs: number | null
  }>
  reposByList: Array<{ id: string; name: string; slug: string; color: string; count: number }>
}

async function req<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  })
  const text = await res.text()
  let data: any = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!res.ok) {
    const msg = (data && data.error) || res.statusText || 'Request failed'
    throw new ApiError(msg, res.status, data)
  }
  return data as T
}

export class ApiError extends Error {
  status: number
  details: unknown
  constructor(message: string, status: number, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

export const api = {
  session: () => req<{ user: SessionUser | null }>('/api/auth/session'),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  demoLogin: (role: Role, username?: string) =>
    req<{ ok: boolean; user: SessionUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ mode: 'demo', role, username }),
    }),
  userLogin: (username: string, groups: string[], displayName?: string) =>
    req<{ ok: boolean; user: SessionUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ mode: 'user', username, groups, displayName }),
    }),
  bitbucketLogin: (role: Role) => {
    window.location.href = `/api/auth/bitbucket/login?demo=${role}`
  },
  githubLogin: (role: Role) => {
    window.location.href = `/api/auth/github/login?demo=${role}`
  },
  gitlabLogin: (role: Role) => {
    window.location.href = `/api/auth/gitlab/login?demo=${role}`
  },
  samlLogin: () => {
    window.location.href = '/api/auth/saml/login'
  },
  providers: () => req<ProvidersResponse>('/api/auth/providers'),
  dashboard: () => req<DashboardData>('/api/dashboard'),
  repositories: () => req<{ repositories: Repository[] }>('/api/repositories'),
  addRepository: (body: { fullName: string; project?: string; provider?: string; baseBranch?: string; onboardingListId?: string | null }) =>
    req<{ repository: Repository }>('/api/repositories', { method: 'POST', body: JSON.stringify(body) }),
  updateRepository: (id: string, body: Partial<{ active: boolean; onboardingListId: string | null; baseBranch: string }>) =>
    req<{ repository: Repository }>(`/api/repositories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteRepository: (id: string) => req<{ ok: boolean }>(`/api/repositories/${id}`, { method: 'DELETE' }),
  onboardingLists: () => req<{ onboardingLists: OnboardingList[] }>('/api/onboarding-lists'),
  onboardingList: (id: string) => req<{ onboardingList: OnboardingList & { repositories: { id: string; fullName: string; active: boolean }[] } }>(`/api/onboarding-lists/${id}`),
  createOnboardingList: (body: Partial<OnboardingList>) =>
    req<{ onboardingList: OnboardingList }>('/api/onboarding-lists', { method: 'POST', body: JSON.stringify(body) }),
  updateOnboardingList: (id: string, body: Partial<OnboardingList>) =>
    req<{ onboardingList: OnboardingList }>(`/api/onboarding-lists/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteOnboardingList: (id: string) => req<{ ok: boolean }>(`/api/onboarding-lists/${id}`, { method: 'DELETE' }),
  jobs: (params?: { repositoryId?: string; limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.repositoryId) q.set('repositoryId', params.repositoryId)
    if (params?.limit) q.set('limit', String(params.limit))
    return req<{ jobs: Job[] }>(`/api/jobs${q.size ? `?${q}` : ''}`)
  },
  triggerJob: (body: { repositoryId: string; dryRun?: boolean }) =>
    req<{ job: Job }>('/api/jobs', { method: 'POST', body: JSON.stringify(body) }),
  job: (id: string) => req<{ job: Job }>(`/api/jobs/${id}`),
  jobLogs: (id: string) => req<{ logs: string }>(`/api/jobs/${id}/logs`),
  jobLogsStructured: (id: string) =>
    req<{ jobId: string; source: string; status: string; lines: Array<{ seq: number; ts: string; level: string; message: string; raw: string | null }> }>(
      `/api/jobs/${id}/logs?structured=1`,
    ),
  cancelJob: (id: string) => req<{ ok: boolean }>(`/api/jobs/${id}/cancel`, { method: 'POST' }),
  explainJob: (id: string, question?: string) =>
    req<{ explanation: string; model: string; backend: string }>(`/api/jobs/${id}/explain`, {
      method: 'POST',
      body: JSON.stringify(question ? { question } : {}),
    }),
  users: () => req<{ users: Array<SessionUser & { active: boolean; lastLoginAt: string | null; createdAt: string }> }>('/api/admin/users'),
  updateUser: (id: string, body: { role?: Role; active?: boolean }) =>
    req<{ user: SessionUser & { active: boolean } }>(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  audit: (params?: { limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.limit) q.set('limit', String(params.limit))
    return req<{ logs: AuditLog[] }>(`/api/admin/audit${q.size ? `?${q}` : ''}`)
  },
  // ---- Log handling ----
  logs: (params?: { q?: string; levels?: string[]; jobId?: string; repositoryId?: string; since?: string; until?: string; limit?: number }) => {
    const q = new URLSearchParams()
    if (params?.q) q.set('q', params.q)
    if (params?.levels?.length) q.set('levels', params.levels.join(','))
    if (params?.jobId) q.set('jobId', params.jobId)
    if (params?.repositoryId) q.set('repositoryId', params.repositoryId)
    if (params?.since) q.set('since', params.since)
    if (params?.until) q.set('until', params.until)
    if (params?.limit) q.set('limit', String(params.limit))
    return req<LogsResult>(`/api/logs${q.size ? `?${q}` : ''}`)
  },
  cleanupLogs: () => req<{ ok: boolean; retentionDays: number; cutoff: string; deletedLines: number; clearedJobs: number }>('/api/admin/logs/cleanup', { method: 'POST' }),
  // ---- Observability ----
  metricsSummary: () => req<MetricsSummary>('/api/metrics/summary'),
  // ---- AI Assistant ----
  testAI: () => req<{ ok: boolean; message: string; model?: string; backend?: string }>('/api/admin/ai/test', { method: 'POST' }),
  settings: () => req<{ settings: Settings }>('/api/settings'),
  updateSettings: (body: Partial<Settings>) =>
    req<{ settings: Settings }>('/api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
}
