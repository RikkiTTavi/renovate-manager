/**
 * Onboarding lists — each defines a distinct onboarding PR + renovate config.
 *
 * GET  /api/onboarding-lists          list (any authenticated user)
 * POST /api/onboarding-lists          create (ADMIN)
 *      body: { name, description?, color?, renovateConfig (object),
 *              prTitle?, prBody?, commitMessage?, isDefault? }
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit, parseJsonField } from '@/lib/api'

export const dynamic = 'force-dynamic'

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60) || `list-${Date.now()}`
}

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const lists = await db.onboardingList.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { repositories: true } } },
  })
  return json({
    onboardingLists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      slug: l.slug,
      description: l.description,
      color: l.color,
      prTitle: l.prTitle,
      prBody: l.prBody,
      commitMessage: l.commitMessage,
      isDefault: l.isDefault,
      renovateConfig: parseJsonField(l.renovateConfig, {}),
      repositoryCount: l._count.repositories,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    })),
  })
}

export async function POST(req: NextRequest) {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return jsonError('Invalid JSON body', 400)
  }
  const name = String(body.name || '').trim()
  if (!name) return jsonError('name is required', 400)
  const slug = body.slug ? String(body.slug) : slugify(name)

  const config = body.renovateConfig && typeof body.renovateConfig === 'object'
    ? body.renovateConfig
    : { $schema: 'https://docs.renovatebot.com/renovate-schema.json', extends: ['config:recommended'] }

  const isDefault = !!body.isDefault
  if (isDefault) {
    await db.onboardingList.updateMany({ where: { isDefault: true }, data: { isDefault: false } })
  }

  const list = await db.onboardingList.create({
    data: {
      name,
      slug,
      description: body.description ? String(body.description) : null,
      color: body.color ? String(body.color) : 'emerald',
      renovateConfig: JSON.stringify(config),
      prTitle: body.prTitle ? String(body.prTitle) : null,
      prBody: body.prBody ? String(body.prBody) : null,
      commitMessage: body.commitMessage ? String(body.commitMessage) : null,
      isDefault,
    },
  })
  await audit(user, 'onboarding.create', 'onboarding_list', list.id, list.name, { slug })
  return json({ onboardingList: list }, 201)
}
