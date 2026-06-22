/**
 * GET /api/jobs/[id]   view + sync status from operator (any authenticated user)
 *
 * If the operator returns 404 for an in-flight job (it restarted and lost the
 * in-memory job), reconcile the DB job to FAILED instead of leaving it stuck
 * in RUNNING forever.
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError, parseJsonField } from '@/lib/api'
import { getOperatorJob, OperatorJobNotFoundError } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const { id } = await ctx.params
  const job = await db.job.findUnique({
    where: { id },
    include: {
      repository: { select: { id: true, fullName: true } },
      triggeredBy: { select: { id: true, username: true, displayName: true } },
    },
  })
  if (!job) return jsonError('Job not found', 404)

  // Sync live status from the operator for in-flight jobs
  if (job.status === 'PENDING' || job.status === 'RUNNING') {
    try {
      const op = await getOperatorJob(job.id)
      const patch: Record<string, unknown> = {}
      if (op.status && op.status !== job.status) patch.status = op.status
      if (op.logs) patch.logs = op.logs
      if (op.prCreated !== undefined) patch.prCreated = op.prCreated
      if (op.prUrl !== undefined) patch.prUrl = op.prUrl
      if (op.packagesUpdated !== undefined) patch.packagesUpdated = op.packagesUpdated
      if (op.errorMessage !== undefined) patch.errorMessage = op.errorMessage
      if (op.durationMs !== undefined) patch.durationMs = op.durationMs
      if ((op.status === 'SUCCESS' || op.status === 'FAILED' || op.status === 'CANCELLED') && !job.completedAt) {
        patch.completedAt = op.completedAt ? new Date(op.completedAt) : new Date()
      }
      if (op.renovateVersion) patch.renovateVersion = op.renovateVersion
      if (Object.keys(patch).length) {
        await db.job.update({ where: { id: job.id }, data: patch })
      }
      // Update repo denormalized summary when finished
      if ((op.status === 'SUCCESS' || op.status === 'FAILED') && job.repository) {
        await db.repository.update({
          where: { id: job.repositoryId },
          data: {
            lastJobAt: new Date(),
            lastJobStatus: op.status,
            lastPrUrl: op.prUrl || null,
            onboarded: op.prCreated ? true : undefined,
          },
        })
      }
      return json({
        job: {
          ...job,
          ...patch,
          configSnapshot: parseJsonField(job.configSnapshot, null),
        },
      })
    } catch (e) {
      if (e instanceof OperatorJobNotFoundError) {
        // Operator lost track of this job (likely restarted). Mark it FAILED
        // so the UI stops polling and the dashboard reflects reality.
        const patch = {
          status: 'FAILED' as const,
          errorMessage: 'Operator lost track of this job (it may have restarted). The run did not complete cleanly.',
          completedAt: new Date(),
        }
        await db.job.update({ where: { id: job.id }, data: patch })
        if (job.repository) {
          await db.repository.update({
            where: { id: job.repositoryId },
            data: { lastJobAt: new Date(), lastJobStatus: 'FAILED' },
          })
        }
        return json({
          job: {
            ...job,
            ...patch,
            configSnapshot: parseJsonField(job.configSnapshot, null),
          },
        })
      }
      // other errors (operator unreachable): return stored state
    }
  }

  return json({
    job: {
      ...job,
      configSnapshot: parseJsonField(job.configSnapshot, null),
    },
  })
}
