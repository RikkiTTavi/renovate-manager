/**
 * POST /api/jobs/[id]/cancel  (OPERATIONS+)
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit } from '@/lib/api'
import { cancelOperatorJob } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireRole('OPERATIONS')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  const { id } = await ctx.params
  const job = await db.job.findUnique({ where: { id }, include: { repository: { select: { fullName: true } } } })
  if (!job) return jsonError('Job not found', 404)
  if (job.status !== 'PENDING' && job.status !== 'RUNNING') {
    return jsonError('Job is not running', 400)
  }
  try {
    await cancelOperatorJob(job.id)
  } catch {
    // best effort
  }
  await db.job.update({ where: { id }, data: { status: 'CANCELLED', completedAt: new Date() } })
  await audit(user, 'job.cancel', 'job', job.id, job.repository?.fullName, {})
  return json({ ok: true, status: 'CANCELLED' })
}
