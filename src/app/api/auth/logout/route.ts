/**
 * POST /api/auth/logout — clear session
 */
import { clearSession, getCurrentUser } from '@/lib/auth'
import { json, audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function POST() {
  const user = await getCurrentUser()
  await audit(user, 'auth.logout', 'user', user?.id, user?.username)
  await clearSession()
  return json({ ok: true })
}
