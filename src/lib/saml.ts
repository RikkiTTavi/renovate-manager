/**
 * SAML Service Provider helper.
 *
 * Uses @node-saml/node-saml to:
 *  - build an AuthNRequest redirect URL to the IdP
 *  - validate the SAML POST response (assertion) from the IdP
 *  - generate SP metadata XML
 *
 * SAML is server-only (uses next/headers indirectly via routes). This module
 * must never be imported from a client component.
 */
import { SAML } from '@node-saml/node-saml'

/** Minimal shape of the Prisma Settings row we need. Avoids importing db types. */
interface SettingsLike {
  samlEnabled: boolean | null
  samlIssuer: string | null
  samlEntryPoint: string | null
  samlCert: string | null
  samlIdpEntityId: string | null
  samlGroupsAttribute: string | null
  samlAdminGroups: string | null
  samlOperationsGroups: string | null
  samlWantAssertionsSigned: boolean | null
}

export interface SamlConfig {
  enabled: boolean
  issuer: string
  entryPoint: string
  cert: string
  idpEntityId?: string
  groupsAttribute: string
  adminGroups: string[]
  operationsGroups: string[]
  wantAssertionsSigned: boolean
}

export function samlConfigFromSettings(s: SettingsLike): SamlConfig | null {
  if (!s.samlEnabled || !s.samlEntryPoint || !s.samlCert) return null
  return {
    enabled: true,
    issuer: s.samlIssuer || 'renovate-operator',
    entryPoint: s.samlEntryPoint,
    cert: s.samlCert,
    idpEntityId: s.samlIdpEntityId || undefined,
    groupsAttribute: s.samlGroupsAttribute || 'groups',
    adminGroups: splitCsv(s.samlAdminGroups),
    operationsGroups: splitCsv(s.samlOperationsGroups),
    wantAssertionsSigned: s.samlWantAssertionsSigned ?? true,
  }
}

function splitCsv(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

/**
 * Build a SAML instance for the given config + callback URL.
 * The callback URL is the ACS endpoint (Assertion Consumer Service).
 *
 * Note: @node-saml/node-saml v5 uses option names: issuer, idpCert, callbackUrl,
 * entryPoint, wantAssertionsSigned, signatureAlgorithm, digestAlgorithm, audience,
 * acceptedClockSkewMs, disableRequestedAuthnContext, identifierFormat.
 */
export function getSaml(cfg: SamlConfig, acsUrl: string): SAML {
  return new SAML({
    issuer: cfg.issuer,
    entryPoint: cfg.entryPoint,
    idpCert: cfg.cert,
    wantAssertionsSigned: cfg.wantAssertionsSigned,
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'sha256',
    acceptedClockSkewMs: 300000,
    audience: cfg.issuer,
    disableRequestedAuthnContext: true,
    identifierFormat: null,
    // ACS URL — used in the SP metadata and to validate the response destination
    callbackUrl: acsUrl,
  } as any)
}

/** Generate the SP metadata XML. */
export async function generateSpMetadata(cfg: SamlConfig, acsUrl: string): Promise<string> {
  const saml = getSaml(cfg, acsUrl)
  // v5 API: generateServiceProviderMetadata(decryptionCert?, publicCerts?)
  // The ACS location comes from options.callbackUrl.
  return saml.generateServiceProviderMetadata(undefined as any, undefined as any) as unknown as string
}

export interface SamlUser {
  nameId: string
  nameIdFormat?: string
  displayName: string
  email?: string
  groups: string[]
  rawAttributes: Record<string, unknown>
}

/**
 * Validate a SAML response (POST SAMLResponse) and extract user attributes.
 * Throws on validation failure.
 */
export async function validateSamlResponse(
  cfg: SamlConfig,
  samlResponse: string,
  acsUrl: string,
): Promise<SamlUser> {
  const saml = getSaml(cfg, acsUrl)
  const profile = await saml.validatePostResponseAsync({ SAMLResponse: samlResponse } as any)
  if (!profile || !profile.nameID) {
    throw new Error('SAML response missing nameID')
  }
  const groups = extractGroups(profile, cfg.groupsAttribute)
  return {
    nameId: String(profile.nameID),
    nameIdFormat: profile.nameIDFormat,
    displayName: (profile.displayName as string) || (profile['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] as string) || String(profile.nameID),
    email: (profile.email as string) || (profile['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'] as string) || undefined,
    groups,
    rawAttributes: profile as Record<string, unknown>,
  }
}

/** Extract group values from a SAML profile. Groups can be a string, array, or nested. */
function extractGroups(profile: any, attr: string): string[] {
  let v = profile[attr]
  if (v === undefined) {
    // Try common AD claim URIs
    v = profile['http://schemas.microsoft.com/ws/2008/06/identity/claims/groups'] ??
      profile['http://schemas.xmlsoap.org/claims/Group'] ??
      profile['memberOf']
  }
  if (v === undefined) return []
  if (Array.isArray(v)) return v.map((x) => String(x))
  if (typeof v === 'string') {
    // Some IdPs send a comma-separated string
    return v.split(',').map((s) => s.trim()).filter(Boolean)
  }
  return [String(v)]
}
