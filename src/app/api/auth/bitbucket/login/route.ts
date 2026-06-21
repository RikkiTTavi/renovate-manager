/**
 * GET /api/auth/bitbucket/login — start Bitbucket OAuth.
 * If no client id configured, redirect to a simulated callback so the UI
 * can still exercise the OAuth round-trip in the sandbox.
 *
 * Optional query:
 *  ?demo=ADMIN|OPERATIONS|READONLY         simulate login as that role
 *  ?demo=user&username=alice&groups=a,b    simulate login as a mapped user
 */
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const BITBUCKET_AUTHORIZE = 'https://bitbucket.org/site/oauth2/authorize'

function clientId() {
  return process.env.BITBUCKET_OAUTH_CLIENT_ID || ''
}
function clientSecret() {
  return process.env.BITBUCKET_OAUTH_CLIENT_SECRET || ''
}
function appBaseUrl(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || 'https'
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
  return `${proto}://${host}`
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const id = clientId()

  // Simulated path (sandbox / no creds)
  if (!id || !clientSecret()) {
    const cb = new URL('/api/auth/bitbucket/callback', url)
    const demo = url.searchParams.get('demo') || 'ADMIN'
    cb.searchParams.set('demo', demo)
    if (url.searchParams.get('username')) cb.searchParams.set('username', url.searchParams.get('username')!)
    if (url.searchParams.get('groups')) cb.searchParams.set('groups', url.searchParams.get('groups')!)
    if (url.searchParams.get('displayName')) cb.searchParams.set('displayName', url.searchParams.get('displayName')!)
    return NextResponse.redirect(cb)
  }

  // Real OAuth
  const redirectUri = `${appBaseUrl(req)}/api/auth/bitbucket/callback`
  const target = new URL(BITBUCKET_AUTHORIZE)
  target.searchParams.set('client_id', id)
  target.searchParams.set('response_type', 'code')
  target.searchParams.set('redirect_uri', redirectUri)
  return NextResponse.redirect(target)
}
