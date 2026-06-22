/**
 * POST /api/admin/logs/cleanup  (ADMIN)
 * Force-run log retention now: delete JobLog rows older than settings.logRetentionDays
 * and clear raw Job.logs on old finished jobs. Returns counts.
 */
import { db } from '@/lib/db'
import { requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function POST() {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  const settings = await db.settings.findUnique({ where: { id: 'singleton' } })
  const days = settings?.logRetentionDays ?? 30
  const cutoff = new Date(Date.now() - days * 86400000)

  const deletedLines = await db.jobLog.deleteMany({ where: { ts: { lt: cutoff } } })
  const clearedJobs = await db.job.updateMany({
    where: { completedAt: { lt: cutoff }, logs: { not: '' } },
    data: { logs: '' },
  })

  await audit(user, 'logs.cleanup', 'settings', 'singleton', 'logs', { days, deletedLines: deletedLines.count, clearedJobs: clearedJobs.count })
  return json({
    ok: true,
    retentionDays: days,
    cutoff,
    deletedLines: deletedLines.count,
    clearedJobs: clearedJobs.count,
  })
}
