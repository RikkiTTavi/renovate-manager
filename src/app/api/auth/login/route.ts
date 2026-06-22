/**
 * POST /api/auth/login — demo / direct login.
 *
 * Body:
 *  - { mode: "demo", role: "ADMIN"|"OPERATIONS"|"READONLY", username?, displayName? }
 *  - { mode: "user", username, groups: string[], displayName? }
 *
 * In demo mode we upsert a user with the chosen role and sign in.
 * In "user" mode we map the given groups to a role via Settings and upsert.
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { computeRole, setSession, type Role } from '@/lib/auth'
import { json, jsonError, audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

const VALID_ROLES: Role[] = ['ADMIN', 'OPERATIONS', 'READONLY']

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return jsonError('Invalid JSON body', 400)
  }

  const mode = body.mode || 'demo'

  if (mode === 'demo') {
    const role = VALID_ROLES.includes(body.role) ? (body.role as Role) : 'READONLY'
    const username = (body.username || `demo-${role.toLowerCase()}`).trim()
    const displayName = (body.displayName || `Demo ${role.charAt(0) + role.slice(1).toLowerCase()} User`).trim()
    const groups = role === 'ADMIN' ? ['renovate-admins'] : role === 'OPERATIONS' ? ['renovate-ops'] : []

    const user = await db.user.upsert({
      where: { username },
      create: {
        username,
        displayName,
        role,
        provider: 'demo',
        groups: JSON.stringify(groups),
        email: `${username}@example.com`,
        lastLoginAt: new Date(),
      },
      update: { role, displayName, groups: JSON.stringify(groups), lastLoginAt: new Date(), active: true },
    })
    await setSession(user.id)
    await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode, role })
    return json({ ok: true, user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role } })
  }

  if (mode === 'user') {
    const username = String(body.username || '').trim()
    if (!username) return jsonError('username required', 400)
    const groups: string[] = Array.isArray(body.groups) ? body.groups.filter((g: unknown) => typeof g === 'string') : []
    const displayName = (body.displayName || username).trim()
    const settings = await db.settings.upsert({
      where: { id: 'singleton' },
      update: {},
      create: { id: 'singleton' },
    })
    const role = computeRole(groups, settings.adminGroup, settings.operationsGroup)
    const user = await db.user.upsert({
      where: { username },
      create: {
        username,
        displayName,
        role,
        provider: 'bitbucket',
        groups: JSON.stringify(groups),
        email: body.email ? String(body.email) : `${username}@bitbucket.org`,
        avatarUrl: body.avatarUrl ? String(body.avatarUrl) : null,
        lastLoginAt: new Date(),
      },
      update: {
        displayName,
        role,
        groups: JSON.stringify(groups),
        email: body.email ? String(body.email) : undefined,
        avatarUrl: body.avatarUrl ? String(body.avatarUrl) : undefined,
        lastLoginAt: new Date(),
        active: true,
      },
    })
    await setSession(user.id)
    await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'user', role, groups })
    return json({ ok: true, user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role } })
  }

  return jsonError('Unknown login mode', 400)
}
