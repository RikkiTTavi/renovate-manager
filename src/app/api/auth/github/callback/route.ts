/**
 * GET /api/auth/github/callback  — GitHub Enterprise OAuth callback.
 *
 * Real: ?code=... → exchange for token → fetch user + org teams → map role → sign in.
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

  // Demo path (sandbox / not configured)
  if (!code || !s.githubEnabled || !s.githubUrl || !s.githubClientId || !s.githubClientSecret) {
    return simulatedCallback(url, demo, s.githubAdminGroups, s.githubOperationsGroups)
  }

  // Real OAuth: exchange code for token
  const tokenUrl = `${s.githubUrl.replace(/\/$/, '')}/login/oauth/access_token`
  const redirectUri = `${appBaseUrl(req)}/api/auth/github/callback`
  let accessToken: string
  try {
    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${s.githubClientId}:${s.githubClientSecret}`).toString('base64'),
      },
      body: JSON.stringify({ client_id: s.githubClientId, client_secret: s.githubClientSecret, code, redirect_uri: redirectUri }),
    })
    if (!tokenRes.ok) return redirectError(url, 'token_exchange_failed')
    const tokenBody = (await tokenRes.json()) as { access_token?: string; error?: string }
    if (!tokenBody.access_token) return redirectError(url, 'no_access_token')
    accessToken = tokenBody.access_token
  } catch {
    return redirectError(url, 'token_exchange_failed')
  }

  const apiBase = `${s.githubUrl.replace(/\/$/, '')}/api/v3`
  const headers = { Authorization: `token ${accessToken}`, Accept: 'application/vnd.github+json' }

  // Fetch user profile
  const userRes = await fetch(`${apiBase}/user`, { headers })
  if (!userRes.ok) return redirectError(url, 'user_fetch_failed')
  const ghUser = (await userRes.json()) as { login: string; name?: string; email?: string; avatar_url?: string }

  // Fetch org teams for role mapping
  const teams: string[] = []
  if (s.githubOrg) {
    try {
      const teamsRes = await fetch(`${apiBase}/orgs/${s.githubOrg}/teams?per_page=100`, { headers })
      if (teamsRes.ok) {
        const teamList = (await teamsRes.json()) as Array<{ slug?: string; name?: string }>
        for (const t of teamList) {
          if (t.slug) teams.push(t.slug)
        }
      }
    } catch {
      // teams optional
    }
  }

  const adminGroups = splitCsv(s.githubAdminGroups)
  const opsGroups = splitCsv(s.githubOperationsGroups)
  const role = computeRole(teams, adminGroups, opsGroups)
  const username = `github:${ghUser.login}`
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName: ghUser.name || ghUser.login,
      email: ghUser.email || `${ghUser.login}@github.local`,
      role,
      provider: 'github',
      groups: JSON.stringify(teams),
      avatarUrl: ghUser.avatar_url || null,
      lastLoginAt: new Date(),
    },
    update: {
      displayName: ghUser.name || ghUser.login,
      email: ghUser.email ?? undefined,
      role,
      groups: JSON.stringify(teams),
      avatarUrl: ghUser.avatar_url ?? undefined,
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'github', role, groups: teams })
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
    username = `github:${usernameParam}`
    groups = groupsParam ? splitCsv(groupsParam) : []
    displayName = usernameParam
  } else {
    username = `github:demo-${requested.toLowerCase()}`
    const adminGroups = splitCsv(adminCsv)
    const opsGroups = splitCsv(opsCsv)
    groups = requested === 'ADMIN' ? adminGroups : requested === 'OPERATIONS' ? opsGroups : []
    displayName = `GitHub ${requested.charAt(0) + requested.slice(1).toLowerCase()} User`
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
      provider: 'github',
      groups: JSON.stringify(groups),
      email: `${username}@github.local`,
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
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'github-demo', role, groups })
  return NextResponse.redirect(new URL('/', url))
}

function redirectError(url: URL, msg: string) {
  const u = new URL('/', url)
  u.searchParams.set('oauth', 'github_error')
  u.searchParams.set('msg', msg)
  return NextResponse.redirect(u)
}
