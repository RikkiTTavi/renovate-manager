/**
 * GET /api/metrics  — Prometheus text exposition for the web app.
 * No auth (Prometheus scrapes without cookies). Intentionally public + cheap.
 *
 * Exposes gauges derived from the DB so a Prometheus scraping the web app
 * sees the same state the UI does. (The operator exposes its own /metrics
 * on :3030 — see openshift/08-servicemonitor.yaml.)
 */
import { db } from '@/lib/db'
import { operatorHealth, getOperatorMetrics } from '@/lib/operator'

export const dynamic = 'force-dynamic'

function gauge(name: string, labels: Record<string, string>, value: number): string {
  const ls = Object.entries(labels)
    .map(([k, v]) => `${k}="${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
    .join(',')
  return `${name}{${ls}} ${value}`
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  // Proxy the operator's /metrics (used by the UI's "raw operator metrics" view).
  if (url.searchParams.get('source') === 'operator') {
    try {
      const text = await getOperatorMetrics()
      return new Response(text, {
        headers: {
          'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      })
    } catch (e) {
      return new Response(`# operator unreachable: ${(e as Error).message}\n`, {
        status: 502,
        headers: { 'Content-Type': 'text/plain' },
      })
    }
  }

  const lines: string[] = []
  const now = Date.now()

  // Aggregate in parallel
  const [
    totalRepos, activeRepos, onboardedRepos,
    totalLists, defaultLists,
    usersByRole, activeUsers,
    jobsByStatus, jobsByTrigger,
    jobsLast24h, failedLast24h, successLast24h,
    totalJobs, totalLogLines, logLinesByLevel,
    auditByAction,
    runningJobs,
  ] = await Promise.all([
    db.repository.count(),
    db.repository.count({ where: { active: true } }),
    db.repository.count({ where: { onboarded: true } }),
    db.onboardingList.count(),
    db.onboardingList.count({ where: { isDefault: true } }),
    db.user.groupBy({ by: ['role'], _count: true }),
    db.user.count({ where: { active: true } }),
    db.job.groupBy({ by: ['status'], _count: true }),
    db.job.groupBy({ by: ['trigger'], _count: true }),
    db.job.count({ where: { createdAt: { gte: new Date(now - 86400000) } } }),
    db.job.count({ where: { status: 'FAILED', createdAt: { gte: new Date(now - 86400000) } } }),
    db.job.count({ where: { status: 'SUCCESS', createdAt: { gte: new Date(now - 86400000) } } }),
    db.job.count(),
    db.jobLog.count(),
    db.jobLog.groupBy({ by: ['level'], _count: true }),
    db.auditLog.groupBy({ by: ['action'], _count: true }),
    db.job.count({ where: { status: 'RUNNING' } }),
  ])

  // Operator up?
  let operatorUp = 0
  let operatorSimulate = 0
  try {
    const h = await operatorHealth()
    operatorUp = h.status === 'ok' ? 1 : 0
    operatorSimulate = h.simulate ? 1 : 0
  } catch {
    operatorUp = 0
  }

  lines.push('# HELP renovate_web_up 1 if the renovate web app is up.', '# TYPE renovate_web_up gauge', 'renovate_web_up 1')
  lines.push('# HELP renovate_operator_up 1 if the operator service is reachable from the web app.', '# TYPE renovate_operator_up gauge', `renovate_operator_up ${operatorUp}`)
  lines.push('# HELP renovate_operator_simulate 1 if the operator is in simulation mode.', '# TYPE renovate_operator_simulate gauge', `renovate_operator_simulate ${operatorSimulate}`)

  lines.push('# HELP renovate_repositories_total Number of repositories in the autodiscover filter.', '# TYPE renovate_repositories_total gauge')
  lines.push(gauge('renovate_repositories_total', { active: 'true', onboarded: 'true' }, await db.repository.count({ where: { active: true, onboarded: true } })))
  lines.push(gauge('renovate_repositories_total', { active: 'true', onboarded: 'false' }, activeRepos - onboardedRepos < 0 ? 0 : activeRepos - await db.repository.count({ where: { active: true, onboarded: true } })))
  lines.push(gauge('renovate_repositories_total', { active: 'false', onboarded: 'true' }, await db.repository.count({ where: { active: false, onboarded: true } })))
  lines.push(gauge('renovate_repositories_total', { active: 'false', onboarded: 'false' }, totalRepos - activeRepos))
  lines.push('# HELP renovate_repositories_total_all Total repositories regardless of labels.', '# TYPE renovate_repositories_total_all gauge', `renovate_repositories_total_all ${totalRepos}`)

  lines.push('# HELP renovate_onboarding_lists_total Number of onboarding lists.', '# TYPE renovate_onboarding_lists_total gauge', `renovate_onboarding_lists_total ${totalLists}`)
  lines.push('# HELP renovate_onboarding_lists_default Number of onboarding lists marked default.', '# TYPE renovate_onboarding_lists_default gauge', `renovate_onboarding_lists_default ${defaultLists}`)

  lines.push('# HELP renovate_users_total Number of users by role.', '# TYPE renovate_users_total gauge')
  for (const r of usersByRole) lines.push(gauge('renovate_users_total', { role: r.role.toLowerCase() }, r._count))
  lines.push('# HELP renovate_users_active_total Number of active users.', '# TYPE renovate_users_active_total gauge', `renovate_users_active_total ${activeUsers}`)

  lines.push('# HELP renovate_jobs_total Number of jobs by status.', '# TYPE renovate_jobs_total gauge')
  for (const s of jobsByStatus) lines.push(gauge('renovate_jobs_total', { status: s.status.toLowerCase() }, s._count))
  lines.push('# HELP renovate_jobs_by_trigger Number of jobs by trigger.', '# TYPE renovate_jobs_by_trigger gauge')
  for (const t of jobsByTrigger) lines.push(gauge('renovate_jobs_by_trigger', { trigger: t.trigger }, t._count))
  lines.push('# HELP renovate_jobs_active Number of currently running jobs.', '# TYPE renovate_jobs_active gauge', `renovate_jobs_active ${runningJobs}`)
  lines.push('# HELP renovate_jobs_total_count Total jobs ever.', '# TYPE renovate_jobs_total_count gauge', `renovate_jobs_total_count ${totalJobs}`)
  lines.push('# HELP renovate_jobs_24h_total Jobs created in the last 24h.', '# TYPE renovate_jobs_24h_total gauge', `renovate_jobs_24h_total ${jobsLast24h}`)
  lines.push('# HELP renovate_jobs_24h_success Jobs succeeded in the last 24h.', '# TYPE renovate_jobs_24h_success gauge', `renovate_jobs_24h_success ${successLast24h}`)
  lines.push('# HELP renovate_jobs_24h_failed Jobs failed in the last 24h.', '# TYPE renovate_jobs_24h_failed gauge', `renovate_jobs_24h_failed ${failedLast24h}`)

  lines.push('# HELP renovate_job_log_lines_total Number of structured log lines stored.', '# TYPE renovate_job_log_lines_total gauge', `renovate_job_log_lines_total ${totalLogLines}`)
  lines.push('# HELP renovate_job_log_lines_by_level Log lines by level.', '# TYPE renovate_job_log_lines_by_level gauge')
  for (const l of logLinesByLevel) lines.push(gauge('renovate_job_log_lines_by_level', { level: l.level.toLowerCase() }, l._count))

  lines.push('# HELP renovate_audit_events_total Audit events by action.', '# TYPE renovate_audit_events_total gauge')
  for (const a of auditByAction) lines.push(gauge('renovate_audit_events_total', { action: a.action }, a._count))

  const body = lines.join('\n') + '\n'
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
