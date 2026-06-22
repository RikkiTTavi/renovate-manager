/**
 * Single onboarding list.
 * GET    /api/onboarding-lists/[id]    view (any authenticated user)
 * PATCH  /api/onboarding-lists/[id]    update (ADMIN)
 * DELETE /api/onboarding-lists/[id]    delete (ADMIN); repos reassigned to null/default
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
  const l = await db.onboardingList.findUnique({
    where: { id },
    include: { repositories: { select: { id: true, fullName: true, active: true } } },
  })
  if (!l) return jsonError('Onboarding list not found', 404)
  return json({
    onboardingList: {
      ...l,
      renovateConfig: parseJsonField(l.renovateConfig, {}),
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
  const existing = await db.onboardingList.findUnique({ where: { id } })
  if (!existing) return jsonError('Onboarding list not found', 404)

  const data: Record<string, unknown> = {}
  if (typeof body.name === 'string') data.name = body.name
  if (typeof body.slug === 'string') data.slug = body.slug
  if (body.description !== undefined) data.description = body.description ? String(body.description) : null
  if (typeof body.color === 'string') data.color = body.color
  if (body.prTitle !== undefined) data.prTitle = body.prTitle ? String(body.prTitle) : null
  if (body.prBody !== undefined) data.prBody = body.prBody ? String(body.prBody) : null
  if (body.commitMessage !== undefined) data.commitMessage = body.commitMessage ? String(body.commitMessage) : null
  if (body.renovateConfig !== undefined && typeof body.renovateConfig === 'object') {
    data.renovateConfig = JSON.stringify(body.renovateConfig)
  }
  if (typeof body.isDefault === 'boolean') {
    if (body.isDefault) {
      await db.onboardingList.updateMany({ where: { isDefault: true, NOT: { id } }, data: { isDefault: false } })
    }
    data.isDefault = body.isDefault
  }

  const updated = await db.onboardingList.update({ where: { id }, data })
  await audit(user, 'onboarding.update', 'onboarding_list', updated.id, updated.name, data)
  return json({ onboardingList: updated })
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
  const existing = await db.onboardingList.findUnique({ where: { id } })
  if (!existing) return jsonError('Onboarding list not found', 404)
  // reassign repos to the default list if any, else null
  const def = await db.onboardingList.findFirst({ where: { isDefault: true, NOT: { id } } })
  await db.repository.updateMany({ where: { onboardingListId: id }, data: { onboardingListId: def?.id ?? null } })
  await db.onboardingList.delete({ where: { id } })
  await audit(user, 'onboarding.delete', 'onboarding_list', existing.id, existing.name, {})
  return json({ ok: true })
}
