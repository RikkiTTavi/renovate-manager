/**
 * GET /api/admin/users      list users (ADMIN)
 * PATCH /api/admin/users/[id]  update role (ADMIN)
 *    (the [id] route lives in a separate file)
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, parseJsonField } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET() {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  void user
  const users = await db.user.findMany({ orderBy: { createdAt: 'desc' } })
  return json({
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email,
      avatarUrl: u.avatarUrl,
      role: u.role,
      provider: u.provider,
      groups: parseJsonField<string[]>(u.groups, []),
      active: u.active,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    })),
  })
}

export async function POST(req: NextRequest) {
  // unused; placeholder
  return jsonError('Method not allowed', 405)
}
