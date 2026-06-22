/**
 * GET /api/logs  (any authenticated user) — cross-job log explorer
 *
 * Query params:
 *  ?q=<text>          full-text search in message/raw (case-insensitive)
 *  ?level=INFO|WARN|ERROR|DEBUG|FATAL   filter by level (single)
 *  ?levels=INFO,WARN  filter by multiple levels (comma)
 *  ?jobId=<id>        restrict to a single job
 *  ?repositoryId=<id> restrict to jobs of a repository
 *  ?since=<ISO>       only lines after this timestamp
 *  ?until=<ISO>       only lines before this timestamp
 *  ?limit=<n>         max lines (default 500, cap 2000)
 *
 * Returns grouped lines plus a level-count summary.
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)

  const url = new URL(req.url)
  const q = url.searchParams.get('q')?.trim() || undefined
  const singleLevel = url.searchParams.get('level')?.toUpperCase() || undefined
  const levelsParam = url.searchParams.get('levels')
    ?.split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
  const levels = levelsParam && levelsParam.length
    ? levelsParam
    : singleLevel
      ? [singleLevel]
      : undefined
  const jobId = url.searchParams.get('jobId') || undefined
  const repositoryId = url.searchParams.get('repositoryId') || undefined
  const since = url.searchParams.get('since') ? new Date(url.searchParams.get('since')!) : undefined
  const until = url.searchParams.get('until') ? new Date(url.searchParams.get('until')!) : undefined
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '500', 10) || 500, 2000)

  // Build a job filter for repository scoping
  const jobWhere: Record<string, unknown> = {}
  if (repositoryId) jobWhere.repositoryId = repositoryId

  const where: Record<string, unknown> = {
    ...(jobId ? { jobId } : {}),
    ...(levels ? { level: { in: levels } } : {}),
    ...(since || until ? { ts: { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) } } : {}),
  }
  if (q) {
    where.OR = [{ message: { contains: q } }, { raw: { contains: q } }]
  }
  if (repositoryId) where.job = { is: { repositoryId } }

  const [lines, levelCounts, total] = await Promise.all([
    db.jobLog.findMany({
      where,
      orderBy: [{ ts: 'desc' }, { seq: 'desc' }],
      take: limit,
      include: {
        job: {
          select: {
            id: true,
            status: true,
            repository: { select: { id: true, fullName: true } },
          },
        },
      },
    }),
    db.jobLog.groupBy({
      by: ['level'],
      _count: true,
      where: {
        ...(levels ? { level: { in: levels } } : {}),
        ...(jobId ? { jobId } : {}),
        ...(repositoryId ? { job: { is: { repositoryId } } } : {}),
        ...(since || until ? { ts: { ...(since ? { gte: since } : {}), ...(until ? { lte: until } : {}) } } : {}),
      },
    }),
    db.jobLog.count({ where }),
  ])

  return json({
    lines: lines.map((l) => ({
      id: l.id,
      jobId: l.jobId,
      seq: l.seq,
      ts: l.ts,
      level: l.level,
      message: l.message,
      raw: l.raw,
      job: l.job,
    })),
    levelCounts: levelCounts.reduce<Record<string, number>>((acc, c) => {
      acc[c.level] = c._count
      return acc
    }, {}),
    total,
    truncated: total > limit,
    limit,
  })
}
