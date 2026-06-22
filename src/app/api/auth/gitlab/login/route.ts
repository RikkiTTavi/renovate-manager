/**
 * GET /api/auth/gitlab/login  — start GitLab self-hosted OAuth.
 * Redirects to {gitlabUrl}/oauth/authorize?client_id=...&scope=read_api
 *
 * Supports ?demo=ROLE shortcut for sandbox testing.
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

  const demo = url.searchParams.get('demo')
  if (demo || !s.gitlabEnabled || !s.gitlabUrl || !s.gitlabClientId || !s.gitlabClientSecret) {
    const cb = new URL('/api/auth/gitlab/callback', url)
    if (demo) cb.searchParams.set('demo', demo)
    if (url.searchParams.get('username')) cb.searchParams.set('username', url.searchParams.get('username')!)
    if (url.searchParams.get('groups')) cb.searchParams.set('groups', url.searchParams.get('groups')!)
    return NextResponse.redirect(cb)
  }

  const redirectUri = `${appBaseUrl(req)}/api/auth/gitlab/callback`
  const target = new URL(`${s.gitlabUrl.replace(/\/$/, '')}/oauth/authorize`)
  target.searchParams.set('client_id', s.gitlabClientId)
  target.searchParams.set('redirect_uri', redirectUri)
  target.searchParams.set('response_type', 'code')
  target.searchParams.set('scope', 'read_api')
  return NextResponse.redirect(target)
}
