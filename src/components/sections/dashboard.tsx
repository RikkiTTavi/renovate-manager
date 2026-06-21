'use client'

import { useEffect, useState } from 'react'
import {
  FolderGit2, ListChecks, PlayCircle, CheckCircle2, XCircle,
  Activity, ArrowRight, RefreshCw, GitPullRequest, Zap,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { api, ApiError, type DashboardData, type SessionUser } from '@/lib/client'
import { StatusBadge, relativeTime, listColor } from '@/components/shared'
import type { Section } from '@/components/app-shell'
import { toast } from 'sonner'

export function DashboardSection({
  user,
  onNavigate,
}: {
  user: SessionUser
  onNavigate: (s: Section) => void
}) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const d = await api.dashboard()
      setData(d)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load dashboard')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">
            Welcome back, {user.displayName.split(' ')[0]}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Monitor your Renovate autodiscover filter, onboarding lists, and job activity.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Stat cards */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<FolderGit2 className="h-5 w-5" />}
          label="Active repositories"
          value={loading ? null : data?.stats.activeRepos}
          sub={loading ? null : `${data?.stats.totalRepos} total in filter`}
          tint="emerald"
          onClick={() => onNavigate('repositories')}
        />
        <StatCard
          icon={<ListChecks className="h-5 w-5" />}
          label="Onboarding lists"
          value={loading ? null : data?.stats.onboardingLists}
          sub={loading ? null : `${data?.stats.onboardedRepos} repos onboarded`}
          tint="violet"
          onClick={() => onNavigate('onboarding')}
        />
        <StatCard
          icon={<Activity className="h-5 w-5" />}
          label="Running jobs"
          value={loading ? null : data?.stats.runningJobs}
          sub={loading ? null : `${data?.stats.totalJobs} total runs`}
          tint="sky"
          onClick={() => onNavigate('jobs')}
        />
        <StatCard
          icon={<PlayCircle className="h-5 w-5" />}
          label="Jobs (24h)"
          value={loading ? null : data?.stats.successJobs24h + data?.stats.failedJobs24h}
          sub={loading ? null : `${data?.stats.successJobs24h} ok · ${data?.stats.failedJobs24h} failed`}
          tint={data && data.stats.failedJobs24h > 0 ? 'rose' : 'emerald'}
          onClick={() => onNavigate('jobs')}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent jobs */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="text-base">Recent jobs</CardTitle>
              <CardDescription>Latest Renovate runs across all repositories</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('jobs')}>
              View all <ArrowRight className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : data && data.recentJobs.length > 0 ? (
              <div className="divide-y">
                {data.recentJobs.map((j) => (
                  <button
                    key={j.id}
                    onClick={() => onNavigate('jobs')}
                    className="flex items-center gap-3 w-full py-2.5 text-left hover:bg-muted/40 -mx-2 px-2 rounded-md transition-colors"
                  >
                    <StatusBadge status={j.status} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{j.repository || '—'}</div>
                      <div className="text-xs text-muted-foreground">
                        {j.trigger} · {j.triggeredBy || 'system'} · {relativeTime(j.createdAt)}
                      </div>
                    </div>
                    {j.prCreated && (
                      <Badge variant="outline" className="text-emerald-700 border-emerald-300/60 gap-1">
                        <GitPullRequest className="h-3 w-3" /> PR
                      </Badge>
                    )}
                    {j.dryRun && <Badge variant="outline" className="text-muted-foreground">dry-run</Badge>}
                  </button>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Zap className="h-8 w-8" />}
                title="No jobs yet"
                description="Trigger your first Renovate run from the Repositories or Jobs page."
              />
            )}
          </CardContent>
        </Card>

        {/* Repos by onboarding list */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Repos by onboarding list</CardTitle>
            <CardDescription>How the filter is distributed</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : data && data.reposByList.length > 0 ? (
              <div className="space-y-3">
                {data.reposByList.map((l) => {
                  const c = listColor(l.color)
                  const total = data.stats.totalRepos || 1
                  const pct = Math.round((l.count / total) * 100)
                  return (
                    <div key={l.id}>
                      <div className="flex items-center justify-between text-sm mb-1">
                        <span className="flex items-center gap-2 font-medium">
                          <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} />
                          {l.name}
                        </span>
                        <span className="text-muted-foreground">{l.count}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                        <div className={`h-full ${c.dot} rounded-full`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No onboarding lists configured.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Role summary */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Your access</CardTitle>
          <CardDescription>What you can do with your current role</CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-3 gap-4 text-sm">
          <RoleCapability
            ok
            title="View everything"
            desc="Repositories, onboarding lists, jobs, and settings."
          />
          <RoleCapability
            ok={user.role !== 'READONLY'}
            title="Trigger jobs"
            desc={user.role !== 'READONLY' ? 'Start and cancel Renovate runs.' : 'Requires Operations or Admin role.'}
          />
          <RoleCapability
            ok={user.role === 'ADMIN'}
            title="Manage everything"
            desc={user.role === 'ADMIN' ? 'Add/remove repos, edit lists, manage users & settings.' : 'Requires Admin role.'}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({
  icon, label, value, sub, tint, onClick,
}: {
  icon: React.ReactNode
  label: string
  value: number | null
  sub: string | null
  tint: 'emerald' | 'violet' | 'sky' | 'rose'
  onClick?: () => void
}) {
  const tints: Record<string, string> = {
    emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  }
  return (
    <Card className="hover:shadow-md transition-shadow cursor-pointer" onClick={onClick}>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</span>
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tints[tint]}`}>{icon}</span>
        </div>
        <div className="mt-2 text-2xl font-bold tabular-nums">
          {value === null ? <Skeleton className="h-7 w-12" /> : value}
        </div>
        {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
      </CardContent>
    </Card>
  )
}

function EmptyState({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground mb-3">{icon}</div>
      <div className="text-sm font-medium">{title}</div>
      <div className="text-xs text-muted-foreground mt-1 max-w-xs">{description}</div>
    </div>
  )
}

function RoleCapability({ ok, title, desc }: { ok: boolean; title: string; desc: string }) {
  return (
    <div className="flex gap-3">
      {ok ? (
        <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="h-5 w-5 text-muted-foreground/40 shrink-0 mt-0.5" />
      )}
      <div>
        <div className={`font-medium ${ok ? '' : 'text-muted-foreground'}`}>{title}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
    </div>
  )
}
