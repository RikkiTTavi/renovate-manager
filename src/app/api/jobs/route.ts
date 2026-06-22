/**
 * Jobs — Renovate runs.
 *
 * GET  /api/jobs           list recent jobs (any authenticated user)
 *      query: ?repositoryId=...&status=...&limit=50
 * POST /api/jobs           trigger a job (OPERATIONS+)
 *      body: { repositoryId, dryRun?, trigger? }
 *                           Calls the Python operator to create the K8s job,
 *                           stores a Job row, polls operator for status updates.
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit, parseJsonField } from '@/lib/api'
import { createOperatorJob, type OperatorJobRequest } from '@/lib/operator'

export const dynamic = 'force-dynamic'

/**
 * Resolve the Renovate API endpoint for a git platform.
 * Bitbucket → public API; GitHub Enterprise → {url}/api/v3; GitLab self-hosted → {url}/api/v4.
 */
function endpointForPlatform(platform: string, s: { githubUrl: string; gitlabUrl: string }): string {
  switch (platform) {
    case 'github':
      return s.githubUrl ? `${s.githubUrl.replace(/\/$/, '')}/api/v3` : ''
    case 'gitlab':
      return s.gitlabUrl ? `${s.gitlabUrl.replace(/\/$/, '')}/api/v4` : ''
    case 'bitbucket':
    default:
      return 'https://api.bitbucket.org/2.0'
  }
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const url = new URL(req.url)
  const repositoryId = url.searchParams.get('repositoryId') || undefined
  const status = url.searchParams.get('status') || undefined
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 200)

  const jobs = await db.job.findMany({
    where: {
      ...(repositoryId ? { repositoryId } : {}),
      ...(status ? { status } : {}),
    },
    include: {
      repository: { select: { id: true, fullName: true } },
      triggeredBy: { select: { id: true, username: true, displayName: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })
  return json({ jobs })
}

export async function POST(req: NextRequest) {
  let user
  try {
    user = await requireRole('OPERATIONS')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return jsonError('Invalid JSON body', 400)
  }
  const repositoryId = String(body.repositoryId || '')
  if (!repositoryId) return jsonError('repositoryId is required', 400)

  const repo = await db.repository.findUnique({
    where: { id: repositoryId },
    include: { onboardingList: true },
  })
  if (!repo) return jsonError('Repository not found', 404)
  if (!repo.active) return jsonError('Repository is not active in the autodiscover filter', 400)

  const settings = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const dryRun = body.dryRun !== undefined ? !!body.dryRun : settings.dryRunDefault
  const trigger = body.trigger === 'scheduled' || body.trigger === 'onboarding' ? body.trigger : 'manual'

  // Resolve the effective renovate config: repo override > onboarding list > default
  const config =
    repo.renovateConfig
      ? parseJsonField<Record<string, unknown>>(repo.renovateConfig, {})
      : repo.onboardingList
        ? parseJsonField<Record<string, unknown>>(repo.onboardingList.renovateConfig, {})
        : { $schema: 'https://docs.renovatebot.com/renovate-schema.json', extends: ['config:recommended'] }

  // Inject platform + endpoint based on the repository's provider so Renovate
  // talks to the right git server (Bitbucket / GitHub Enterprise / GitLab self-hosted).
  const platform = (repo.provider || 'bitbucket').toLowerCase()
  const endpoint = endpointForPlatform(platform, settings)
  if (platform !== 'bitbucket') {
    config.platform = platform
  }
  if (endpoint) {
    config.endpoint = endpoint
  }

  // Persist a PENDING job row first
  const job = await db.job.create({
    data: {
      repositoryId: repo.id,
      status: 'PENDING',
      trigger,
      triggeredById: user.id,
      dryRun,
      configSnapshot: JSON.stringify(config),
      branch: repo.baseBranch,
    },
  })

  // Ask the operator to start the actual renovate job
  const opReq: OperatorJobRequest = {
    jobId: job.id,
    repository: repo.fullName,
    baseBranch: repo.baseBranch,
    dryRun,
    trigger,
    renovateConfig: config,
    onboarding: repo.onboardingList
      ? { prTitle: repo.onboardingList.prTitle, prBody: repo.onboardingList.prBody, commitMessage: repo.onboardingList.commitMessage }
      : {},
    renovateImage: settings.renovateImage,
    platform,
    endpoint: endpoint || undefined,
  }

  try {
    const opRes = await createOperatorJob(opReq)
    await db.job.update({
      where: { id: job.id },
      data: { status: opRes.status === 'PENDING' ? 'RUNNING' : (opRes.status as any), startedAt: new Date() },
    })
  } catch (e: any) {
    await db.job.update({
      where: { id: job.id },
      data: { status: 'FAILED', errorMessage: `Operator error: ${e.message}`, completedAt: new Date() },
    })
    await audit(user, 'job.trigger.failed', 'job', job.id, repo.fullName, { error: e.message })
    return jsonError(`Failed to start job: ${e.message}`, 502)
  }

  await audit(user, 'job.trigger', 'job', job.id, repo.fullName, { trigger, dryRun })
  return json({ job: { id: job.id, repositoryId: repo.id, status: 'RUNNING', trigger, dryRun } }, 201)
}
