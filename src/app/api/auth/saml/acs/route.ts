/**
 * SAML Assertion Consumer Service (ACS).
 *
 * POST /api/auth/saml/acs  — IdP POSTs SAMLResponse here after authenticating.
 *   form: SAMLResponse=<base64>&RelayState=<url-or-empty>
 *
 * Also accepts GET (some IdPs use GET binding) for testing convenience.
 *
 * On success: validates the assertion, extracts NameID + AD groups, maps groups
 * to a role via Settings, upserts the user, sets the session cookie, redirects
 * to RelayState (or "/").
 * On failure: redirects to /?oauth=saml_error&msg=...
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { samlConfigFromSettings, validateSamlResponse } from '@/lib/saml'
import { computeRole } from '@/lib/rbac'
import { setSession } from '@/lib/auth'
import { audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

function appBaseUrl(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || 'https'
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
  return `${proto}://${host}`
}

function redirectError(req: NextRequest, msg: string) {
  const u = new URL('/', req.url)
  u.searchParams.set('oauth', 'saml_error')
  u.searchParams.set('msg', msg)
  return NextResponse.redirect(u)
}

export async function POST(req: NextRequest) {
  const form = await req.formData()
  const samlResponse = String(form.get('SAMLResponse') || '')
  const relayState = String(form.get('RelayState') || '/')
  if (!samlResponse) return redirectError(req, 'missing_response')

  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const cfg = samlConfigFromSettings(s)
  if (!cfg) return redirectError(req, 'saml_disabled')

  const acsUrl = `${appBaseUrl(req)}/api/auth/saml/acs`
  let samlUser
  try {
    samlUser = await validateSamlResponse(cfg, samlResponse, acsUrl)
  } catch (e: any) {
    return redirectError(req, encodeURIComponent(e.message || 'validation_failed'))
  }

  const role = computeRole(samlUser.groups, cfg.adminGroups, cfg.operationsGroups)
  // Use the SAML nameID as the unique username (often email or userPrincipalName).
  const username = samlUser.nameId
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName: samlUser.displayName || username,
      email: samlUser.email ?? `${username}@saml`,
      role,
      provider: 'saml',
      groups: JSON.stringify(samlUser.groups),
      lastLoginAt: new Date(),
    },
    update: {
      displayName: samlUser.displayName || username,
      email: samlUser.email ?? undefined,
      role,
      groups: JSON.stringify(samlUser.groups),
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, {
    mode: 'saml',
    role,
    groups: samlUser.groups,
  })

  const target = safeRelayTarget(relayState, req)
  return NextResponse.redirect(target)
}

// Allow GET for easy browser testing (some IdPs use GET binding)
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const samlResponse = url.searchParams.get('SAMLResponse')
  if (!samlResponse) return redirectError(req, 'missing_response')
  const fakeForm = new FormData()
  fakeForm.append('SAMLResponse', samlResponse)
  fakeForm.append('RelayState', url.searchParams.get('RelayState') || '/')
  return POST(new NextRequest(req.url, { method: 'POST', body: fakeForm }))
}

function safeRelayTarget(relayState: string, req: NextRequest): URL {
  // Only allow same-origin redirects
  try {
    const u = new URL(relayState, req.url)
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
    if (u.host === host) return u
  } catch {
    /* fall through */
  }
  return new URL('/', req.url)
}
