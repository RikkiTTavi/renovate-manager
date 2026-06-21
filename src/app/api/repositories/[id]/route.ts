/**
 * Single repository (autodiscover filter entry).
 *
 * GET    /api/repositories/[id]                view (any authenticated user)
 * PATCH  /api/repositories/[id]                update (ADMIN): active toggle,
 *        onboardingListId, baseBranch, renovateConfig
 * DELETE /api/repositories/[id]                remove from filter (ADMIN)
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit, parseJsonField } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const { id } = await ctx.params
  const r = await db.repository.findUnique({
    where: { id },
    include: { onboardingList: true, addedBy: { select: { username: true, displayName: true } } },
  })
  if (!r) return jsonError('Repository not found', 404)
  return json({
    repository: {
      ...r,
      renovateConfig: parseJsonField(r.renovateConfig, null),
      onboardingList: r.onboardingList
        ? { id: r.onboardingList.id, name: r.onboardingList.name, slug: r.onboardingList.slug, color: r.onboardingList.color }
        : null,
    },
  })
}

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
  const existing = await db.repository.findUnique({ where: { id } })
  if (!existing) return jsonError('Repository not found', 404)

  const data: Record<string, unknown> = {}
  if (typeof body.active === 'boolean') data.active = body.active
  if (typeof body.onboarded === 'boolean') data.onboarded = body.onboarded
  if (typeof body.baseBranch === 'string') data.baseBranch = body.baseBranch
  if (typeof body.project === 'string') data.project = body.project
  if (body.onboardingListId !== undefined) data.onboardingListId = body.onboardingListId || null
  if (body.renovateConfig !== undefined) data.renovateConfig = body.renovateConfig ? JSON.stringify(body.renovateConfig) : null

  const updated = await db.repository.update({ where: { id }, data, include: { onboardingList: true } })
  await audit(user, 'repo.update', 'repository', updated.id, updated.fullName, data)
  return json({ repository: updated })
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  const { id } = await ctx.params
  const existing = await db.repository.findUnique({ where: { id } })
  if (!existing) return jsonError('Repository not found', 404)
  await db.repository.delete({ where: { id } })
  await audit(user, 'repo.remove', 'repository', existing.id, existing.fullName, {})
  return json({ ok: true })
}
