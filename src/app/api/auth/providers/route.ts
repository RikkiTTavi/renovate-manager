/**
 * GET /api/auth/providers  (public — no auth)
 *
 * Returns which identity providers are enabled + their display config (no secrets).
 * The login page uses this to render the right SSO buttons.
 *
 * The `visible` flag on each provider is driven by auth.config.yaml
 * (visibleProviders + providerOrder). A button only shows if `visible` is true
 * AND `enabled` is true (Bitbucket is always enabled via demo fallback).
 *
 * Also returns `autoLoginReader` from the YAML config so the login page knows
 * whether to auto-sign-in read-only visitors.
 */
import { db } from '@/lib/db'
import { json } from '@/lib/api'
import { getAuthConfig, orderedVisibleProviders } from '@/lib/auth-config'

export const dynamic = 'force-dynamic'

export async function GET() {
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const cfg = getAuthConfig()

  const allProviders = {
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

  // Apply YAML visibility + ordering
  const ordered = orderedVisibleProviders({
    bitbucket: true,
    github: allProviders.github.enabled,
    gitlab: allProviders.gitlab.enabled,
    saml: allProviders.saml.enabled,
  })

  // Build the final ordered list of visible providers (what the login page renders)
  const visible = ordered.map(({ id, enabled }) => ({
    id,
    ...allProviders[id],
    enabled,
    visible: true,
  }))

  return json({
    providers: allProviders,
    visible, // ordered list of providers to actually show as buttons
    autoLoginReader: cfg.autoLoginReader,
    autoLoginReaderUsername: cfg.autoLoginReaderUsername,
    configLoaded: cfg.loaded,
    configPath: cfg.sourcePath,
  })
}
