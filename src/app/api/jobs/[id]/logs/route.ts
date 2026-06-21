/**
 * GET /api/jobs/[id]/logs  (any authenticated user) — syncs latest logs from operator
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'
import { getOperatorJob } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const { id } = await ctx.params
  const job = await db.job.findUnique({ where: { id } })
  if (!job) return jsonError('Job not found', 404)

  let logs = job.logs
  if (job.status === 'PENDING' || job.status === 'RUNNING') {
    try {
      const op = await getOperatorJob(job.id)
      logs = op.logs || logs
      await db.job.update({ where: { id }, data: { logs } })
    } catch {
      // ignore
    }
  }
  return json({ logs })
}
