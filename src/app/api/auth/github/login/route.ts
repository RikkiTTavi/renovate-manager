/**
 * GET /api/auth/github/login  — start GitHub Enterprise OAuth.
 * Redirects to {githubUrl}/login/oauth/authorize?client_id=...&scope=read:org,repo
 *
 * If GitHub is disabled or misconfigured, redirects to /?oauth=github_unconfigured.
 * Also supports a ?demo=ROLE shortcut for sandbox testing (same as Bitbucket).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

function appBaseUrl(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || 'https'
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
  return `${proto}://${host}`
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })

  // Demo shortcut (sandbox) — same pattern as Bitbucket
  const demo = url.searchParams.get('demo')
  if (demo || !s.githubEnabled || !s.githubUrl || !s.githubClientId || !s.githubClientSecret) {
    const cb = new URL('/api/auth/github/callback', url)
    if (demo) cb.searchParams.set('demo', demo)
    if (url.searchParams.get('username')) cb.searchParams.set('username', url.searchParams.get('username')!)
    if (url.searchParams.get('groups')) cb.searchParams.set('groups', url.searchParams.get('groups')!)
    return NextResponse.redirect(cb)
  }

  const redirectUri = `${appBaseUrl(req)}/api/auth/github/callback`
  const target = new URL(`${s.githubUrl.replace(/\/$/, '')}/login/oauth/authorize`)
  target.searchParams.set('client_id', s.githubClientId)
  target.searchParams.set('redirect_uri', redirectUri)
  target.searchParams.set('scope', 'read:org repo')
  target.searchParams.set('allow_signup', 'false')
  return NextResponse.redirect(target)
}
