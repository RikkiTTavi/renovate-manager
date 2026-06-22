/**
 * Client-safe RBAC types & helpers.
 * This module must NOT import any server-only Next.js APIs (next/headers, etc.)
 * so it can be imported from client components.
 */

export type Role = 'ADMIN' | 'OPERATIONS' | 'READONLY'

export const ROLE_RANK: Record<Role, number> = { READONLY: 0, OPERATIONS: 1, ADMIN: 2 }

/**
 * Compute a user's role from their group memberships.
 * Admin group(s) → ADMIN; operations group(s) → OPERATIONS; else READONLY.
 * The admin/ops group arguments accept a single slug or a comma-separated list
 * (e.g. "renovate-admins,platform-eng") so callers can pass Settings fields directly.
 */
export function computeRole(
  groups: string[],
  adminGroup: string | string[],
  opsGroup: string | string[],
): Role {
  const adminGroups = Array.isArray(adminGroup) ? adminGroup : splitCsv(adminGroup)
  const opsGroups = Array.isArray(opsGroup) ? opsGroup : splitCsv(opsGroup)
  if (adminGroups.some((g) => groups.includes(g))) return 'ADMIN'
  if (opsGroups.some((g) => groups.includes(g))) return 'OPERATIONS'
  return 'READONLY'
}

function splitCsv(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

/**
 * Permission helpers (used client + server).
 */
export const Permissions = {
  view: () => true, // any authenticated user
  triggerJobs: (r: Role) => ROLE_RANK[r] >= ROLE_RANK.OPERATIONS,
  manageRepos: (r: Role) => r === 'ADMIN',
  manageOnboarding: (r: Role) => r === 'ADMIN',
  manageUsers: (r: Role) => r === 'ADMIN',
  manageSettings: (r: Role) => r === 'ADMIN',
  viewAudit: (r: Role) => r === 'ADMIN',
} as const
