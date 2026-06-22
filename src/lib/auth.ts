/**
 * Authentication & session management.
 *
 * Strategy: a signed (HMAC-SHA256) session cookie containing the user id.
 * Roles: ADMIN > OPERATIONS > READONLY.
 *
 * Two sign-in paths:
 *  1. Bitbucket OAuth (real) — only when BITBUCKET_OAUTH_CLIENT_ID is set.
 *  2. Demo login — always available; lets you sign in as a Bitbucket user
 *     and (in dev) choose which groups you belong to, which map to a role.
 *
 * Role mapping is driven by Settings: adminGroup / operationsGroup slugs.
 */

import { cookies } from 'next/headers'
import { createHmac, timingSafeEqual } from 'crypto'
import { db } from './db'
import { computeRole, ROLE_RANK, type Role, Permissions } from './rbac'

// Re-export client-safe RBAC helpers so server code can import from a single place.
export { computeRole, ROLE_RANK, type Role, Permissions }

const SESSION_COOKIE = 'rv_session'
const SESSION_TTL = 60 * 60 * 24 * 7 // 7 days

function secret(): string {
  return process.env.NEXTAUTH_SECRET || process.env.SESSION_SECRET || 'renovate-operator-dev-secret-change-me'
}

function sign(payload: string): string {
  const mac = createHmac('sha256', secret()).update(payload).digest('base64url')
  return `${payload}.${mac}`
}

function verify(token: string): string | null {
  const idx = token.lastIndexOf('.')
  if (idx < 0) return null
  const payload = token.slice(0, idx)
  const mac = token.slice(idx + 1)
  const expected = createHmac('sha256', secret()).update(payload).digest('base64url')
  try {
    if (timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return payload
  } catch {
    return null
  }
  return null
}

export async function setSession(userId: string): Promise<void> {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL
  const payload = JSON.stringify({ uid: userId, exp: expires })
  const token = sign(Buffer.from(payload).toString('base64url'))
  const store = await cookies()
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL,
  })
}

export async function clearSession(): Promise<void> {
  const store = await cookies()
  store.delete(SESSION_COOKIE)
}

export interface SessionUser {
  id: string
  username: string
  displayName: string
  email: string | null
  avatarUrl: string | null
  role: Role
  groups: string[]
  provider: string
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  if (!token) return null
  const payloadB64 = verify(token)
  if (!payloadB64) return null
  let payload: { uid: string; exp: number }
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString())
  } catch {
    return null
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) return null
  const user = await db.user.findUnique({ where: { id: payload.uid } })
  if (!user || !user.active) return null
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    role: user.role as Role,
    groups: safeParseGroups(user.groups),
    provider: user.provider,
  }
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getCurrentUser()
  if (!u) throw new AuthError('Not authenticated', 401)
  return u
}

export async function requireRole(min: Role): Promise<SessionUser> {
  const u = await requireUser()
  if (ROLE_RANK[u.role] < ROLE_RANK[min]) {
    throw new AuthError('Insufficient permissions', 403)
  }
  return u
}

export class AuthError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function safeParseGroups(s: string): string[] {
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
