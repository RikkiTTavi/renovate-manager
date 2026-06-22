/**
 * GET /api/auth/providers  (public — no auth)
 *
 * Returns which identity providers are enabled + their display config (no secrets).
 * The login page uses this to render the right SSO buttons.
 */
import { db } from '@/lib/db'
import { json } from '@/lib/api'

export const dynamic = 'force-dynamic'

export async function GET() {
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })

  const providers = {
    bitbucket: {
      enabled: true, // always available (demo fallback if no OAuth creds)
      label: 'Bitbucket',
      configured: !!(process.env.BITBUCKET_OAUTH_CLIENT_ID && process.env.BITBUCKET_OAUTH_CLIENT_SECRET),
    },
    github: {
      enabled: s.githubEnabled ?? false,
      label: 'GitHub Enterprise',
      configured: !!(s.githubUrl && s.githubClientId && s.githubClientSecret),
      url: s.githubUrl || '',
    },
    gitlab: {
      enabled: s.gitlabEnabled ?? false,
      label: 'GitLab',
      configured: !!(s.gitlabUrl && s.gitlabClientId && s.gitlabClientSecret),
      url: s.gitlabUrl || '',
    },
    saml: {
      enabled: s.samlEnabled ?? false,
      label: 'SSO / SAML',
      configured: !!(s.samlEntryPoint && s.samlCert),
      issuer: s.samlIssuer || '',
    },
  }

  return json({ providers })
}
