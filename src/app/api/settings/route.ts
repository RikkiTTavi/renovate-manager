/**
 * GET  /api/settings   (any authenticated user — non-secret)
 * PATCH /api/settings  (ADMIN)
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, requireRole, AuthError } from '@/lib/auth'
import { json, jsonError, audit } from '@/lib/api'
import { invalidateAiConfigCache } from '@/lib/ai'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)
  const s = await db.settings.upsert({ where: { id: 'singleton' }, update: {}, create: { id: 'singleton' } })
  return json({ settings: s })
}

export async function PATCH(req: NextRequest) {
  let user
  try {
    user = await requireRole('ADMIN')
  } catch (e) {
    if (e instanceof AuthError) return jsonError(e.message, e.status)
    throw e
  }
  let body: any
  try {
    body = await req.json()
  } catch {
    return jsonError('Invalid JSON body', 400)
  }
  const data: Record<string, unknown> = {}
  for (const k of [
    'bitbucketWorkspace', 'adminGroup', 'operationsGroup',
    'renovateImage', 'renovateSchedule', 'dryRunDefault',
    'targetNamespace', 'serviceAccount', 'gitPlatform',
    'logsPvc', 'logsPvcMountPath', 'logRetentionDays',
    'prometheusUrl', 'grafanaUrl',
    // SAML / SSO
    'samlEnabled', 'samlIssuer', 'samlEntryPoint', 'samlCert', 'samlIdpEntityId',
    'samlGroupsAttribute', 'samlAdminGroups', 'samlOperationsGroups', 'samlWantAssertionsSigned',
    // GitHub Enterprise
    'githubEnabled', 'githubUrl', 'githubClientId', 'githubClientSecret',
    'githubOrg', 'githubAdminGroups', 'githubOperationsGroups',
    // GitLab self-hosted
    'gitlabEnabled', 'gitlabUrl', 'gitlabClientId', 'gitlabClientSecret',
    'gitlabAdminGroups', 'gitlabOperationsGroups',
    // AI Assistant (OpenAI-compatible)
    'aiEnabled', 'aiBaseUrl', 'aiApiKey', 'aiModel',
  ]) {
    if (body[k] !== undefined) data[k] = body[k]
  }
  if (!Object.keys(data).length) return jsonError('Nothing to update', 400)
  const updated = await db.settings.upsert({
    where: { id: 'singleton' },
    update: data,
    create: { id: 'singleton', ...(data as any) },
  })
  // Invalidate the AI config cache so the next explain request picks up new settings
  invalidateAiConfigCache()
  await audit(user, 'settings.update', 'settings', 'singleton', 'settings', data)
  return json({ settings: updated })
}
