/**
 * GET /api/auth/saml/login  — start SAML AuthNRequest.
 * Redirects the user to the IdP's SSO URL.
 *
 * If SAML is disabled or misconfigured, redirects to /?oauth=saml_unconfigured.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { samlConfigFromSettings, getSaml } from '@/lib/saml'

export const dynamic = 'force-dynamic'

function appBaseUrl(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || 'https'
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
  return `${proto}://${host}`
}

export async function GET(req: NextRequest) {
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const cfg = samlConfigFromSettings(s)
  if (!cfg) {
    const u = new URL('/', req.url)
    u.searchParams.set('oauth', 'saml_unconfigured')
    return NextResponse.redirect(u)
  }
  const acsUrl = `${appBaseUrl(req)}/api/auth/saml/acs`
  const saml = getSaml(cfg, acsUrl)
  try {
    // v5: getAuthorizeUrlAsync(RelayState, host, options)
    // RelayState carries a redirect target back to the UI; default to "/"
    const relayState = new URL('/', req.url).toString()
    const url = await saml.getAuthorizeUrlAsync(relayState, undefined, {} as any)
    return NextResponse.redirect(url)
  } catch (e: any) {
    const u = new URL('/', req.url)
    u.searchParams.set('oauth', 'saml_error')
    u.searchParams.set('msg', encodeURIComponent(e.message || 'unknown'))
    return NextResponse.redirect(u)
  }
}
