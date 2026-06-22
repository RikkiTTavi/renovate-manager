/**
 * POST /api/auth/auto-reader  (public — no auth)
 *
 * Creates (or reuses) a read-only user and signs them in. Used by the server
 * component for `autoLoginReader` mode so visitors transparently get a
 * read-only session without seeing the login page.
 *
 * Enabled only when auth.config.yaml has `autoLoginReader: true`. If disabled,
 * returns 403 so the page falls back to showing the login page.
 */
import { db } from '@/lib/db'
import { setSession } from '@/lib/auth'
import { getAuthConfig } from '@/lib/auth-config'
import { json, jsonError, audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function POST() {
  const cfg = getAuthConfig()
  if (!cfg.autoLoginReader) {
    return jsonError('Auto-reader login is not enabled', 403)
  }
  const username = cfg.autoLoginReaderUsername || 'anonymous-reader'
  const displayName = cfg.autoLoginReaderDisplayName || 'Anonymous Reader'
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName,
      role: 'READONLY',
      provider: 'auto-reader',
      groups: '[]',
      email: `${username}@auto-reader.local`,
      lastLoginAt: new Date(),
    },
    update: {
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'auto-reader' })
  return json({ ok: true, user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role } })
}
