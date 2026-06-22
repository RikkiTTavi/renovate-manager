/**
 * GET /api/auth/gitlab/callback  — GitLab self-hosted OAuth callback.
 *
 * Real: ?code=... → exchange for token → fetch user + groups → map role → sign in.
 * Demo (sandbox): ?demo=ROLE → simulate the round-trip.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { computeRole } from '@/lib/rbac'
import { setSession } from '@/lib/auth'
import { audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

function appBaseUrl(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto') || 'https'
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'localhost:3000'
  return `${proto}://${host}`
}

function splitCsv(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const demo = url.searchParams.get('demo')
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })

  // Demo path
  if (!code || !s.gitlabEnabled || !s.gitlabUrl || !s.gitlabClientId || !s.gitlabClientSecret) {
    return simulatedCallback(url, demo, s.gitlabAdminGroups, s.gitlabOperationsGroups)
  }

  // Real OAuth: exchange code for token
  const tokenUrl = `${s.gitlabUrl.replace(/\/$/, '')}/oauth/token`
  const redirectUri = `${appBaseUrl(req)}/api/auth/gitlab/callback`
  let accessToken: string
  try {
    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: s.gitlabClientId,
        client_secret: s.gitlabClientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    })
    if (!tokenRes.ok) return redirectError(url, 'token_exchange_failed')
    const tokenBody = (await tokenRes.json()) as { access_token?: string; error?: string }
    if (!tokenBody.access_token) return redirectError(url, 'no_access_token')
    accessToken = tokenBody.access_token
  } catch {
    return redirectError(url, 'token_exchange_failed')
  }

  const apiBase = `${s.gitlabUrl.replace(/\/$/, '')}/api/v4`
  const headers = { Authorization: `Bearer ${accessToken}` }

  // Fetch user profile
  const userRes = await fetch(`${apiBase}/user`, { headers })
  if (!userRes.ok) return redirectError(url, 'user_fetch_failed')
  const glUser = (await userRes.json()) as { username: string; name?: string; email?: string; avatar_url?: string; id: number }

  // Fetch group memberships for role mapping
  const groups: string[] = []
  try {
    const groupsRes = await fetch(`${apiBase}/groups?min_access_level=10&per_page=100`, { headers })
    if (groupsRes.ok) {
      const groupList = (await groupsRes.json()) as Array<{ full_path?: string; name?: string }>
      for (const g of groupList) {
        if (g.full_path) groups.push(g.full_path)
      }
    }
  } catch {
    // groups optional
  }

  const adminGroups = splitCsv(s.gitlabAdminGroups)
  const opsGroups = splitCsv(s.gitlabOperationsGroups)
  const role = computeRole(groups, adminGroups, opsGroups)
  const username = `gitlab:${glUser.username}`
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName: glUser.name || glUser.username,
      email: glUser.email || `${glUser.username}@gitlab.local`,
      role,
      provider: 'gitlab',
      groups: JSON.stringify(groups),
      avatarUrl: glUser.avatar_url || null,
      lastLoginAt: new Date(),
    },
    update: {
      displayName: glUser.name || glUser.username,
      email: glUser.email ?? undefined,
      role,
      groups: JSON.stringify(groups),
      avatarUrl: glUser.avatar_url ?? undefined,
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'gitlab', role, groups })
  return NextResponse.redirect(new URL('/', url))
}

async function simulatedCallback(url: URL, demo: string | null, adminCsv: string, opsCsv: string) {
  const requested = (['ADMIN', 'OPERATIONS', 'READONLY'].includes(demo || '') ? demo : 'ADMIN') as
    | 'ADMIN'
    | 'OPERATIONS'
    | 'READONLY'
  const usernameParam = url.searchParams.get('username')
  const groupsParam = url.searchParams.get('groups')

  let username: string
  let groups: string[]
  let displayName: string
  if (usernameParam) {
    username = `gitlab:${usernameParam}`
    groups = groupsParam ? splitCsv(groupsParam) : []
    displayName = usernameParam
  } else {
    username = `gitlab:demo-${requested.toLowerCase()}`
    const adminGroups = splitCsv(adminCsv)
    const opsGroups = splitCsv(opsCsv)
    groups = requested === 'ADMIN' ? adminGroups : requested === 'OPERATIONS' ? opsGroups : []
    displayName = `GitLab ${requested.charAt(0) + requested.slice(1).toLowerCase()} User`
  }

  const adminGroups = splitCsv(adminCsv)
  const opsGroups = splitCsv(opsCsv)
  const role = computeRole(groups, adminGroups, opsGroups)
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName,
      role,
      provider: 'gitlab',
      groups: JSON.stringify(groups),
      email: `${username}@gitlab.local`,
      lastLoginAt: new Date(),
    },
    update: {
      displayName,
      role,
      groups: JSON.stringify(groups),
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'gitlab-demo', role, groups })
  return NextResponse.redirect(new URL('/', url))
}

function redirectError(url: URL, msg: string) {
  const u = new URL('/', url)
  u.searchParams.set('oauth', 'gitlab_error')
  u.searchParams.set('msg', msg)
  return NextResponse.redirect(u)
}
