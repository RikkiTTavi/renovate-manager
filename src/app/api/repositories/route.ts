/**
 * Repositories = the autodiscover filter (whitelist).
 * Only active repos receive PRs from Renovate.
 *
 * GET  /api/repositories            list (any authenticated user)
 * POST /api/repositories            add repo to whitelist (ADMIN)
 *      body: { fullName, project?, baseBranch?, onboardingListId?, active? }
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit, parseJsonField } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)

  const repos = await db.repository.findMany({
    include: { onboardingList: true, addedBy: { select: { username: true, displayName: true } } },
    orderBy: { fullName: 'asc' },
  })
  return json({
    repositories: repos.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      project: r.project,
      provider: r.provider,
      baseBranch: r.baseBranch,
      active: r.active,
      onboarded: r.onboarded,
      onboardingList: r.onboardingList
        ? { id: r.onboardingList.id, name: r.onboardingList.name, slug: r.onboardingList.slug, color: r.onboardingList.color }
        : null,
      renovateConfig: parseJsonField(r.renovateConfig, null),
      addedBy: r.addedBy,
      addedAt: r.addedAt,
      lastJobAt: r.lastJobAt,
      lastJobStatus: r.lastJobStatus,
      lastPrUrl: r.lastPrUrl,
    })),
  })
}

export async function POST(req: NextRequest) {
  let user
  try {
    user = await requireRole('ADMIN')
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
  const fullName = String(body.fullName || '').trim()
  if (!fullName) return jsonError('fullName is required', 400)
  if (!fullName.includes('/')) return jsonError('fullName must be in the form workspace/repo', 400)

  const existing = await db.repository.findUnique({ where: { fullName } })
  if (existing) return jsonError('Repository already in the autodiscover filter', 409)

  // Determine onboarding list
  let onboardingListId: string | null = body.onboardingListId || null
  if (!onboardingListId) {
    const def = await db.onboardingList.findFirst({ where: { isDefault: true } })
    onboardingListId = def?.id ?? null
  }

  const [workspace, repoName] = fullName.split('/')
  const provider = ['bitbucket', 'github', 'gitlab'].includes(body.provider) ? body.provider : 'bitbucket'
  const repo = await db.repository.create({
    data: {
      fullName,
      project: body.project || workspace,
      provider,
      baseBranch: body.baseBranch || 'main',
      active: body.active !== false,
      onboardingListId,
      renovateConfig: body.renovateConfig ? JSON.stringify(body.renovateConfig) : null,
      addedById: user.id,
    },
    include: { onboardingList: true },
  })
  await audit(user, 'repo.add', 'repository', repo.id, repo.fullName, { onboardingListId, provider })
  return json({ repository: repo }, 201)
}
