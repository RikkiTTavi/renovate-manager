/**
 * Client-safe RBAC types & helpers.
 * This module must NOT import any server-only Next.js APIs (next/headers, etc.)
 * so it can be imported from client components.
 */

export type Role = 'ADMIN' | 'OPERATIONS' | 'READONLY'

export const ROLE_RANK: Record<Role, number> = { READONLY: 0, OPERATIONS: 1, ADMIN: 2 }

/**
 * Compute a user's role from their Bitbucket group memberships.
 * Admin group → ADMIN; operations group → OPERATIONS; else READONLY.
 */
export function computeRole(groups: string[], adminGroup: string, opsGroup: string): Role {
  if (groups.includes(adminGroup)) return 'ADMIN'
  if (groups.includes(opsGroup)) return 'OPERATIONS'
  return 'READONLY'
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
