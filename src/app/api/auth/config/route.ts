/**
 * GET /api/auth/config  (ADMIN only)
 *
 * Returns the current auth.config.yaml values (read-only) so admins can see
 * which providers are visible + whether auto-reader is enabled, without
 * needing shell access to the YAML file.
 */
import { requireRole, AuthError } from '@/lib/auth'
import { getAuthConfig } from '@/lib/auth-config'
import { json, jsonError } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  const cfg = getAuthConfig()
  return json({ config: cfg })
}
