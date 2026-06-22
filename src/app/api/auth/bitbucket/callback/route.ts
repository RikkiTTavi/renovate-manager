/**
 * Bitbucket OAuth callback.
 *
 * GET /api/auth/bitbucket/callback?code=...           real OAuth exchange
 * GET /api/auth/bitbucket/callback?demo=ADMIN         simulated OAuth (dev)
 * GET /api/auth/bitbucket/callback?demo=user&username=...&groups=a,b
 *
 * When BITBUCKET_OAUTH_CLIENT_ID is configured we do the real code-for-token
 * exchange and fetch the user + workspace groups. Otherwise we simulate.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { computeRole, setSession } from '@/lib/auth'
import { audit } from '@/lib/api'

export const dynamic = 'force-dynamic'

const BITBUCKET_TOKEN = 'https://bitbucket.org/site/oauth2/access_token'
const BITBUCKET_USER = 'https://api.bitbucket.org/2.0/user'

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
  const code = url.searchParams.get('code')
  const demo = url.searchParams.get('demo')

  if (code && clientId() && clientSecret()) {
    return realOAuth(req, url, code)
  }
  // Simulated / demo callback
  return simulatedCallback(url, demo)
}

async function realOAuth(req: NextRequest, url: URL, code: string) {
  const redirectUri = `${appBaseUrl(req)}/api/auth/bitbucket/callback`
  const tokenRes = await fetch(BITBUCKET_TOKEN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${clientId()}:${clientSecret()}`).toString('base64'),
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
  })
  if (!tokenRes.ok) return redirectError(url, 'token_exchange_failed')
  const token = (await tokenRes.json()) as { access_token: string }
  const accessToken = token.access_token

  const userRes = await fetch(BITBUCKET_USER, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!userRes.ok) return redirectError(url, 'user_fetch_failed')
  const bbUser = (await userRes.json()) as {
    username: string
    display_name: string
    links?: { avatar?: { href: string } }
  }

  const settings = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const groups: string[] = []
  try {
    const groupsRes = await fetch(
      `https://api.bitbucket.org/2.0/workspaces/${settings.bitbucketWorkspace}/members`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    if (groupsRes.ok) {
      const data = (await groupsRes.json()) as { values?: { slug?: string; group?: { slug?: string } }[] }
      for (const v of data.values || []) {
        const slug = v.group?.slug || v.slug
        if (slug) groups.push(slug)
      }
    }
  } catch {
    // groups optional
  }

  const role = computeRole(groups, settings.adminGroup, settings.operationsGroup)
  const username = bbUser.username
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName: bbUser.display_name || username,
      role,
      provider: 'bitbucket',
      groups: JSON.stringify(groups),
      avatarUrl: bbUser.links?.avatar?.href || null,
      lastLoginAt: new Date(),
    },
    update: {
      displayName: bbUser.display_name || username,
      role,
      groups: JSON.stringify(groups),
      avatarUrl: bbUser.links?.avatar?.href || null,
      lastLoginAt: new Date(),
      active: true,
    },
  })
  await setSession(user.id)
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'bitbucket', role, groups })
  return NextResponse.redirect(new URL('/', url))
}

async function simulatedCallback(url: URL, demo: string | null) {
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
    username = usernameParam
    groups = groupsParam ? groupsParam.split(',').map((s) => s.trim()).filter(Boolean) : []
    displayName = username
  } else {
    username = `demo-${requested.toLowerCase()}`
    groups = requested === 'ADMIN' ? ['renovate-admins'] : requested === 'OPERATIONS' ? ['renovate-ops'] : []
    displayName = `Demo ${requested.charAt(0) + requested.slice(1).toLowerCase()} User`
  }

  const settings = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  const role = computeRole(groups, settings.adminGroup, settings.operationsGroup)
  const user = await db.user.upsert({
    where: { username },
    create: {
      username,
      displayName,
      role,
      provider: 'bitbucket',
      groups: JSON.stringify(groups),
      email: `${username}@bitbucket.org`,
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
  await audit({ id: user.id }, 'auth.login', 'user', user.id, user.username, { mode: 'bitbucket-demo', role, groups })
  return NextResponse.redirect(new URL('/', url))
}

function redirectError(url: URL, msg: string) {
  const redirect = new URL('/', url)
  redirect.searchParams.set('oauth', 'error')
  redirect.searchParams.set('msg', msg)
  return NextResponse.redirect(redirect)
}
