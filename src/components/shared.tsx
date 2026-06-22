/**
 * Shared UI helpers: role + status badges, color maps, formatters.
 */
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { Role } from '@/lib/rbac'
import type { JobStatus } from '@/lib/client'

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin',
  OPERATIONS: 'Operations',
  READONLY: 'Read-only',
}

export const ROLE_VARIANT: Record<Role, string> = {
  ADMIN: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300/60',
  OPERATIONS: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300/60',
  READONLY: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300/60',
}

export function RoleBadge({ role, className }: { role: Role; className?: string }) {
  return (
    <Badge variant="outline" className={cn('font-medium', ROLE_VARIANT[role], className)}>
      {ROLE_LABEL[role]}
    </Badge>
  )
}

export const STATUS_STYLE: Record<JobStatus, string> = {
  PENDING: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300/60',
  RUNNING: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 border-sky-300/60',
  SUCCESS: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300/60',
  FAILED: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border-red-300/60',
  CANCELLED: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 border-zinc-300/60',
}

export function StatusBadge({ status, className }: { status: JobStatus; className?: string }) {
  const pulse = status === 'RUNNING' || status === 'PENDING'
  return (
    <Badge variant="outline" className={cn('font-medium gap-1.5', STATUS_STYLE[status], className)}>
      {pulse && <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
      </span>}
      {status}
    </Badge>
  )
}

/** Tailwind text/bg classes for the onboarding list color stored in DB. */
export const LIST_COLOR_CLASS: Record<string, { dot: string; soft: string; text: string; border: string }> = {
  emerald: { dot: 'bg-emerald-500', soft: 'bg-emerald-50 dark:bg-emerald-950/40', text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-200 dark:border-emerald-900' },
  amber: { dot: 'bg-amber-500', soft: 'bg-amber-50 dark:bg-amber-950/40', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-200 dark:border-amber-900' },
  violet: { dot: 'bg-violet-500', soft: 'bg-violet-50 dark:bg-violet-950/40', text: 'text-violet-700 dark:text-violet-300', border: 'border-violet-200 dark:border-violet-900' },
  slate: { dot: 'bg-slate-500', soft: 'bg-slate-50 dark:bg-slate-900/40', text: 'text-slate-700 dark:text-slate-300', border: 'border-slate-200 dark:border-slate-800' },
  sky: { dot: 'bg-sky-500', soft: 'bg-sky-50 dark:bg-sky-950/40', text: 'text-sky-700 dark:text-sky-300', border: 'border-sky-200 dark:border-sky-900' },
  rose: { dot: 'bg-rose-500', soft: 'bg-rose-50 dark:bg-rose-950/40', text: 'text-rose-700 dark:text-rose-300', border: 'border-rose-200 dark:border-rose-900' },
}

export function listColor(name: string) {
  return LIST_COLOR_CLASS[name] || LIST_COLOR_CLASS.emerald
}

/** Tailwind classes for log level badges. */
export const LOG_LEVEL_STYLE: Record<string, string> = {
  INFO: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 border-sky-300/60',
  DEBUG: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-300/60',
  WARN: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300/60',
  WARNING: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300/60',
  ERROR: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border-red-300/60',
  FATAL: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-300/60',
  TRACE: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300 border-violet-300/60',
  OTHER: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 border-zinc-300/60',
}

export function LogLevelBadge({ level, className }: { level: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn('font-mono text-[10px] px-1.5 py-0 h-5', LOG_LEVEL_STYLE[level] || LOG_LEVEL_STYLE.OTHER, className)}>
      {level}
    </Badge>
  )
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const diff = Date.now() - d.getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const days = Math.floor(h / 24)
  if (days < 30) return `${days}d ago`
  return d.toLocaleDateString()
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return '—'
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}s`
  const m = Math.floor(s / 60)
  return `${m}m ${Math.floor(s % 60)}s`
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}
