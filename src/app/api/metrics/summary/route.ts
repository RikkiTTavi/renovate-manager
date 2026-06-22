/**
 * GET /api/metrics/summary  (any authenticated user)
 * JSON snapshot for the Observability dashboard UI (charts can't parse Prometheus text).
 */
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'
import { operatorHealth, operatorCapabilities } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)

  const now = Date.now()
  const day = 86400000

  // Parallel aggregation
  const [
    totalRepos, activeRepos,
    totalLists,
    usersByRole, totalUsers,
    jobsByStatus, totalJobs, runningJobs,
    failed24h, success24h, jobs24h,
    logLinesByLevel, totalLogLines,
    operatorUp, operatorCapabilitiesVal,
    jobsByDayRaw,
    packagesUpdatedRows,
  ] = await Promise.all([
    db.repository.count(),
    db.repository.count({ where: { active: true } }),
    db.onboardingList.count(),
    db.user.groupBy({ by: ['role'], _count: true }),
    db.user.count(),
    db.job.groupBy({ by: ['status'], _count: true }),
    db.job.count(),
    db.job.count({ where: { status: 'RUNNING' } }),
    db.job.count({ where: { status: 'FAILED', createdAt: { gte: new Date(now - day) } } }),
    db.job.count({ where: { status: 'SUCCESS', createdAt: { gte: new Date(now - day) } } }),
    db.job.count({ where: { createdAt: { gte: new Date(now - day) } } }),
    db.jobLog.groupBy({ by: ['level'], _count: true }),
    db.jobLog.count(),
    operatorHealth().then(() => true).catch(() => false),
    operatorCapabilities().catch(() => null),
    db.job.findMany({
      where: { createdAt: { gte: new Date(now - 14 * day) } },
      select: { createdAt: true, status: true, durationMs: true },
      orderBy: { createdAt: 'asc' },
    }),
    db.job.findMany({
      where: { status: 'SUCCESS', createdAt: { gte: new Date(now - 14 * day) } },
      select: { packagesUpdated: true, prCreated: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ])

  // Bucket jobs by day for the 14-day trend
  const days: Array<{ date: string; success: number; failed: number; cancelled: number; running: number; total: number }> = []
  for (let i = 13; i >= 0; i--) {
    const start = new Date(now - i * day)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start.getTime() + day)
    const inDay = jobsByDayRaw.filter((j) => {
      const t = new Date(j.createdAt).getTime()
      return t >= start.getTime() && t < end.getTime()
    })
    days.push({
      date: start.toISOString().slice(0, 10),
      success: inDay.filter((j) => j.status === 'SUCCESS').length,
      failed: inDay.filter((j) => j.status === 'FAILED').length,
      cancelled: inDay.filter((j) => j.status === 'CANCELLED').length,
      running: inDay.filter((j) => j.status === 'RUNNING' || j.status === 'PENDING').length,
      total: inDay.length,
    })
  }

  // Avg duration over last 14d (success only)
  const durations = jobsByDayRaw.filter((j) => j.status === 'SUCCESS' && j.durationMs).map((j) => j.durationMs as number)
  const avgDurationMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0
  const p95DurationMs = durations.length ? durations.sort((a, b) => a - b)[Math.floor(durations.length * 0.95)] ?? 0 : 0

  // Packages updated + PRs created (14d)
  const packagesUpdated14d = packagesUpdatedRows.reduce((s, j) => s + (j.packagesUpdated || 0), 0)
  const prsCreated14d = packagesUpdatedRows.filter((j) => j.prCreated).length

  const jobsByStatusMap: Record<string, number> = {}
  for (const s of jobsByStatus) jobsByStatusMap[s.status] = s._count
  const usersByRoleMap: Record<string, number> = {}
  for (const u of usersByRole) usersByRoleMap[u.role] = u._count
  const logLinesByLevelMap: Record<string, number> = {}
  for (const l of logLinesByLevel) logLinesByLevelMap[l.level] = l._count

  const successRate = totalJobs > 0
    ? Math.round(((jobsByStatusMap.SUCCESS || 0) / totalJobs) * 1000) / 10
    : 100

  return json({
    operator: {
      up: operatorUp,
      simulate: operatorCapabilitiesVal?.simulate ?? null,
      k8sAvailable: operatorCapabilitiesVal?.k8sAvailable ?? null,
      metricsEnabled: operatorCapabilitiesVal?.metricsEnabled ?? null,
      logsPvcMounted: operatorCapabilitiesVal?.logsPvcMounted ?? null,
      renovateImage: operatorCapabilitiesVal?.renovateImage ?? null,
      namespace: operatorCapabilitiesVal?.namespace ?? null,
    },
    gauges: {
      totalRepos,
      activeRepos,
      totalLists,
      totalUsers,
      totalJobs,
      runningJobs,
      totalLogLines,
      jobs24h,
      success24h,
      failed24h,
      successRate,
      avgDurationMs,
      p95DurationMs,
      packagesUpdated14d,
      prsCreated14d,
    },
    breakdowns: {
      jobsByStatus: jobsByStatusMap,
      usersByRole: usersByRoleMap,
      logLinesByLevel: logLinesByLevelMap,
    },
    trend: {
      days,
    },
    endpoints: {
      operatorMetrics: '/api/metrics?source=operator',
      webMetrics: '/api/metrics',
    },
  })
}
