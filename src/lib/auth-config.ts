/**
 * Server-only YAML auth configuration loader.
 *
 * Reads `auth.config.yaml` (path overridable via AUTH_CONFIG_PATH env var) and
 * caches the parsed result, re-reading only when the file's mtime changes.
 *
 * This module MUST NOT be imported from client components — it uses `fs` and
 * is intended for use in API routes and server components only.
 */
import { readFileSync, statSync } from 'fs'
import { existsSync } from 'fs'
import { join } from 'path'
import * as yaml from 'js-yaml'

export interface AuthConfig {
  /** Auto-sign-in unauthenticated visitors as read-only. */
  autoLoginReader: boolean
  /** Username for the auto-reader session. */
  autoLoginReaderUsername: string
  /** Display name for the auto-reader session. */
  autoLoginReaderDisplayName: string
  /** Which provider buttons to show on the login page. */
  visibleProviders: Array<'bitbucket' | 'github' | 'gitlab' | 'saml'>
  /** Display order of provider buttons. */
  providerOrder: Array<'bitbucket' | 'github' | 'gitlab' | 'saml'>
  /** Path of the file that was loaded (for display in Settings). */
  sourcePath: string
  /** Whether the config file was found. */
  loaded: boolean
}

const DEFAULT_CONFIG: Omit<AuthConfig, 'sourcePath' | 'loaded'> = {
  autoLoginReader: false,
  autoLoginReaderUsername: 'anonymous-reader',
  autoLoginReaderDisplayName: 'Anonymous Reader',
  visibleProviders: ['bitbucket', 'github', 'gitlab', 'saml'],
  providerOrder: ['saml', 'bitbucket', 'github', 'gitlab'],
}

const VALID_PROVIDERS = ['bitbucket', 'github', 'gitlab', 'saml'] as const
type ProviderId = (typeof VALID_PROVIDERS)[number]

function configPath(): string {
  return process.env.AUTH_CONFIG_PATH || join(process.cwd(), 'auth.config.yaml')
}

let cached: AuthConfig | null = null
let cachedMtime = 0

function parse(raw: unknown): Omit<AuthConfig, 'sourcePath' | 'loaded'> {
  const cfg = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result = { ...DEFAULT_CONFIG }

  if (typeof cfg.autoLoginReader === 'boolean') result.autoLoginReader = cfg.autoLoginReader
  if (typeof cfg.autoLoginReaderUsername === 'string' && cfg.autoLoginReaderUsername.trim())
    result.autoLoginReaderUsername = cfg.autoLoginReaderUsername.trim()
  if (typeof cfg.autoLoginReaderDisplayName === 'string' && cfg.autoLoginReaderDisplayName.trim())
    result.autoLoginReaderDisplayName = cfg.autoLoginReaderDisplayName.trim()

  if (Array.isArray(cfg.visibleProviders)) {
    const filtered = cfg.visibleProviders
      .filter((p): p is ProviderId => typeof p === 'string' && (VALID_PROVIDERS as readonly string[]).includes(p))
    if (filtered.length) result.visibleProviders = filtered
  }
  if (Array.isArray(cfg.providerOrder)) {
    const filtered = cfg.providerOrder
      .filter((p): p is ProviderId => typeof p === 'string' && (VALID_PROVIDERS as readonly string[]).includes(p))
    if (filtered.length) result.providerOrder = filtered
  }
  return result
}

/** Load (or return cached) the auth config. Safe to call on every request. */
export function getAuthConfig(): AuthConfig {
  const path = configPath()
  try {
    if (!existsSync(path)) {
      cached = { ...DEFAULT_CONFIG, sourcePath: path, loaded: false }
      cachedMtime = 0
      return cached
    }
    const mtime = statSync(path).mtimeMs
    if (cached && mtime === cachedMtime) return cached
    const raw = readFileSync(path, 'utf-8')
    const parsed = yaml.load(raw)
    cached = { ...parse(parsed), sourcePath: path, loaded: true }
    cachedMtime = mtime
    return cached
  } catch (e) {
    // On any error, fall back to defaults so the app stays usable.
    cached = { ...DEFAULT_CONFIG, sourcePath: path, loaded: false }
    cachedMtime = 0
    return cached
  }
}

/**
 * Return the visible providers in display order, filtered by both the YAML
 * `visibleProviders` list and the provided enabled-set (from DB settings).
 * Bitbucket is always considered enabled (demo fallback).
 */
export function orderedVisibleProviders(
  enabledSet: { bitbucket: boolean; github: boolean; gitlab: boolean; saml: boolean },
): Array<{ id: ProviderId; enabled: boolean }> {
  const cfg = getAuthConfig()
  const visible = new Set<ProviderId>(cfg.visibleProviders)
  // Use providerOrder to sort; any visible provider not in order goes last
  const orderRank = new Map<ProviderId, number>(
    cfg.providerOrder.map((p, i) => [p, i]),
  )
  return (VALID_PROVIDERS as readonly ProviderId[])
    .filter((p) => visible.has(p))
    .sort((a, b) => (orderRank.get(a) ?? 99) - (orderRank.get(b) ?? 99))
    .map((p) => ({ id: p, enabled: p === 'bitbucket' ? true : enabledSet[p] }))
}
