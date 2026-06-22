/**
 * PATCH /api/admin/users/[id]   update role / active (ADMIN)
 *      body: { role?: "ADMIN"|"OPERATIONS"|"READONLY", active?: boolean }
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireRole, AuthError, type Role } from '@/lib/auth'
import { json, jsonError, audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

const VALID_ROLES: Role[] = ['ADMIN', 'OPERATIONS', 'READONLY']

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  const { id } = await ctx.params
  let body: any
  try {
    body = await req.json()
  } catch {
    return jsonError('Invalid JSON body', 400)
  }
  const target = await db.user.findUnique({ where: { id } })
  if (!target) return jsonError('User not found', 404)

  const data: Record<string, unknown> = {}
  if (typeof body.role === 'string' && VALID_ROLES.includes(body.role as Role)) data.role = body.role
  if (typeof body.active === 'boolean') data.active = body.active

  if (!Object.keys(data).length) return jsonError('Nothing to update', 400)

  const updated = await db.user.update({ where: { id }, data })
  await audit(user, 'user.role.update', 'user', updated.id, updated.username, data)
  return json({ user: updated })
}
