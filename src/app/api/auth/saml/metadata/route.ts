/**
 * GET /api/auth/saml/metadata  — SP metadata XML for configuring the IdP.
 * Public (no auth) — this URL is given to the IdP / AD admins.
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { samlConfigFromSettings, generateSpMetadata } from '@/lib/saml'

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
    return new Response('SAML is not enabled', { status: 404, headers: { 'Content-Type': 'text/plain' } })
  }
  const acsUrl = `${appBaseUrl(req)}/api/auth/saml/acs`
  try {
    const xml = await generateSpMetadata(cfg, acsUrl)
    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  } catch (e: any) {
    return new Response(`Failed to generate metadata: ${e.message}`, { status: 500, headers: { 'Content-Type': 'text/plain' } })
  }
}
