/**
 * GET /api/dashboard  (any authenticated user)
 * Aggregated stats for the overview page.
 */
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)

  const [totalRepos, activeRepos, onboardedRepos, onboardingLists, runningJobs, totalJobs, failedJobs24h, successJobs24h] =
    await Promise.all([
      db.repository.count(),
      db.repository.count({ where: { active: true } }),
      db.repository.count({ where: { onboarded: true } }),
      db.onboardingList.count(),
      db.job.count({ where: { status: 'RUNNING' } }),
      db.job.count(),
      db.job.count({ where: { status: 'FAILED', createdAt: { gte: new Date(Date.now() - 86400000) } } }),
      db.job.count({ where: { status: 'SUCCESS', createdAt: { gte: new Date(Date.now() - 86400000) } } }),
    ])

  const recentJobs = await db.job.findMany({
    take: 8,
    orderBy: { createdAt: 'desc' },
    include: { repository: { select: { fullName: true } }, triggeredBy: { select: { username: true, displayName: true } } },
  })

  const reposByList = await db.onboardingList.findMany({
    include: { _count: { select: { repositories: true } } },
    orderBy: { name: 'asc' },
  })

  return json({
    stats: {
      totalRepos,
      activeRepos,
      onboardedRepos,
      onboardingLists,
      runningJobs,
      totalJobs,
      failedJobs24h,
      successJobs24h,
    },
    recentJobs: recentJobs.map((j) => ({
      id: j.id,
      status: j.status,
      trigger: j.trigger,
      dryRun: j.dryRun,
      prCreated: j.prCreated,
      prUrl: j.prUrl,
      packagesUpdated: j.packagesUpdated,
      repository: j.repository?.fullName,
      triggeredBy: j.triggeredBy?.displayName,
      createdAt: j.createdAt,
      completedAt: j.completedAt,
      durationMs: j.durationMs,
    })),
    reposByList: reposByList.map((l) => ({
      id: l.id,
      name: l.name,
      slug: l.slug,
      color: l.color,
      count: l._count.repositories,
    })),
  })
}
