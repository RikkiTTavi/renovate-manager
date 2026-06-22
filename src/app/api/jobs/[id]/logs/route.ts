/**
 * GET /api/jobs/[id]/logs  (any authenticated user)
 *
 * Syncs latest logs from the operator AND persists structured log lines into
 * the JobLog table (dedup by [jobId, seq]) so they survive operator restarts
 * and can be searched/filtered across all jobs in the Logs explorer.
 *
 * Query: ?structured=1  → return parsed lines from JobLog instead of raw text
 *                         (still syncs from operator first for live jobs)
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'
import { getOperatorJob, getOperatorStructuredLogs, OperatorJobNotFoundError } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const { id } = await ctx.params
  const job = await db.job.findUnique({ where: { id } })
  if (!job) return jsonError('Job not found', 404)

  const structured = req.nextUrl.searchParams.get('structured') === '1'
  const isLive = job.status === 'PENDING' || job.status === 'RUNNING'

  // Lazily enforce retention on read (cheap: only when logs are touched)
  await enforceRetention().catch(() => {})

  // Sync from operator for live jobs (or recent finished jobs we never synced)
  if (isLive || (job.logs === '' && (job.status === 'SUCCESS' || job.status === 'FAILED'))) {
    try {
      // Pull structured lines + raw status. Don't use Promise.all here so the
      // OperatorJobNotFoundError from either call is propagated (handled below).
      const opStatus = await getOperatorJob(job.id)
      const opLogs = await getOperatorStructuredLogs(job.id).catch((e) => {
        // If status was found but logs weren't, treat logs as null (non-fatal)
        if (e instanceof OperatorJobNotFoundError) throw e
        return null
      })

      if (opStatus) {
        const patch: Record<string, unknown> = {}
        if (opStatus.logs) patch.logs = opStatus.logs
        if (opStatus.status && opStatus.status !== job.status) patch.status = opStatus.status
        if (opStatus.prCreated !== undefined) patch.prCreated = opStatus.prCreated
        if (opStatus.prUrl !== undefined) patch.prUrl = opStatus.prUrl
        if (opStatus.packagesUpdated !== undefined) patch.packagesUpdated = opStatus.packagesUpdated
        if (opStatus.errorMessage !== undefined) patch.errorMessage = opStatus.errorMessage
        if (opStatus.durationMs !== undefined) patch.durationMs = opStatus.durationMs
        if (opStatus.renovateVersion) patch.renovateVersion = opStatus.renovateVersion
        if ((opStatus.status === 'SUCCESS' || opStatus.status === 'FAILED' || opStatus.status === 'CANCELLED') && !job.completedAt) {
          patch.completedAt = opStatus.completedAt ? new Date(opStatus.completedAt) : new Date()
        }
        if (Object.keys(patch).length) {
          await db.job.update({ where: { id: job.id }, data: patch })
        }
        if ((opStatus.status === 'SUCCESS' || opStatus.status === 'FAILED') && job.repositoryId) {
          await db.repository.update({
            where: { id: job.repositoryId },
            data: {
              lastJobAt: new Date(),
              lastJobStatus: opStatus.status,
              lastPrUrl: opStatus.prUrl || null,
              onboarded: opStatus.prCreated ? true : undefined,
            },
          }).catch(() => {})
        }
      }

      if (opLogs && opLogs.lines.length) {
        // Upsert structured lines (dedup by [jobId, seq])
        const jobStart = job.startedAt ?? new Date()
        await Promise.all(
          opLogs.lines.map((line) =>
            db.jobLog.upsert({
              where: { jobId_seq: { jobId: job.id, seq: line.seq } },
              create: {
                jobId: job.id,
                seq: line.seq,
                ts: safeDate(line.ts, jobStart),
                level: normalizeLevel(line.level),
                message: line.message,
                raw: line.raw ?? null,
              },
              update: {},
            }),
          ),
        )
        if (opLogs.source) {
          await db.job.update({ where: { id: job.id }, data: { logSource: opLogs.source } }).catch(() => {})
        }
      }
    } catch (e) {
      if (e instanceof OperatorJobNotFoundError) {
        // Operator lost track of this job (likely restarted). Mark it FAILED
        // so the UI stops live-polling and the dashboard reflects reality.
        await db.job.update({
          where: { id: job.id },
          data: {
            status: 'FAILED',
            errorMessage: 'Operator lost track of this job (it may have restarted). The run did not complete cleanly.',
            completedAt: new Date(),
          },
        })
        if (job.repositoryId) {
          await db.repository.update({
            where: { id: job.repositoryId },
            data: { lastJobAt: new Date(), lastJobStatus: 'FAILED' },
          }).catch(() => {})
        }
      }
      // other errors (operator unreachable): fall through to DB
    }
  }

  if (structured) {
    const lines = await db.jobLog.findMany({
      where: { jobId: job.id },
      orderBy: { seq: 'asc' },
    })
    return json({
      jobId: job.id,
      source: job.logSource,
      status: job.status,
      lines: lines.map((l) => ({
        seq: l.seq,
        ts: l.ts,
        level: l.level,
        message: l.message,
        raw: l.raw,
      })),
    })
  }

  return json({ logs: job.logs })
}

function safeDate(iso: string | undefined, fallback: Date): Date {
  if (!iso) return fallback
  const d = new Date(iso)
  return isNaN(d.getTime()) ? fallback : d
}

function normalizeLevel(l: string): string {
  const u = (l || 'INFO').toUpperCase()
  if (u === 'WARNING') return 'WARN'
  if (['INFO', 'WARN', 'ERROR', 'DEBUG', 'FATAL', 'TRACE', 'OTHER'].includes(u)) return u
  return 'OTHER'
}

/** Delete JobLog rows + clear Job.logs older than settings.logRetentionDays. */
async function enforceRetention() {
  const settings = await db.settings.findUnique({ where: { id: 'singleton' } })
  const days = settings?.logRetentionDays ?? 30
  const cutoff = new Date(Date.now() - days * 86400000)
  // Delete old job log lines (cascade-safe: rows whose job was deleted already gone)
  await db.jobLog.deleteMany({ where: { ts: { lt: cutoff } } })
  // Clear raw logs on old finished jobs (keep the job row for history)
  await db.job.updateMany({
    where: { completedAt: { lt: cutoff }, logs: { not: '' } },
    data: { logs: '' },
  })
}
