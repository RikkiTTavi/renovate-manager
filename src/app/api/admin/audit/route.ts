/**
 * GET /api/admin/audit   audit log (ADMIN)
 *    query: ?limit=100&action=...&userId=...
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, parseJsonField } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  void user
  const url = new URL(req.url)
  const action = url.searchParams.get('action') || undefined
  const userId = url.searchParams.get('userId') || undefined
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 500)

  const logs = await db.auditLog.findMany({
    where: { ...(action ? { action } : {}), ...(userId ? { userId } : {}) },
    include: { user: { select: { username: true, displayName: true } } },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })
  return json({
    logs: logs.map((l) => ({
      id: l.id,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      targetLabel: l.targetLabel,
      details: parseJsonField(l.details, {}),
      user: l.user,
      createdAt: l.createdAt,
    })),
  })
}
