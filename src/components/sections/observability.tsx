'use client'

import { useEffect, useState, useCallback } from 'react'
import {
  Gauge, RefreshCw, Activity, CheckCircle2, XCircle, Clock, Package,
  GitPullRequest, TrendingUp, Server, HardDrive, ExternalLink, Loader2,
  Boxes, Users,
} from 'lucide-react'
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, AreaChart, Area,
} from 'recharts'
import { api, ApiError, type MetricsSummary, type SessionUser, type Settings } from '@/lib/client'
import { formatDuration, LOG_LEVEL_STYLE } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const STATUS_COLORS: Record<string, string> = {
  SUCCESS: '#10b981',
  FAILED: '#ef4444',
  RUNNING: '#0ea5e9',
  PENDING: '#64748b',
  CANCELLED: '#71717a',
}
const LEVEL_COLORS: Record<string, string> = {
  INFO: '#0ea5e9',
  DEBUG: '#64748b',
  WARN: '#f59e0b',
  ERROR: '#ef4444',
  FATAL: '#f43f5e',
  TRACE: '#8b5cf6',
  OTHER: '#a1a1aa',
}
const ROLE_COLORS: Record<string, string> = {
  ADMIN: '#10b981',
  OPERATIONS: '#f59e0b',
  READONLY: '#64748b',
}

export function ObservabilitySection({ user }: { user: SessionUser }) {
  const [summary, setSummary] = useState<MetricsSummary | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loading, setLoading] = useState(true)
  const [operatorMetrics, setOperatorMetrics] = useState<string>('')
  const [webMetrics, setWebMetrics] = useState<string>('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, st] = await Promise.all([api.metricsSummary(), api.settings().catch(() => null)])
      setSummary(s)
      if (st) setSettings(st.settings)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load metrics')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [load])

  async function loadRawMetrics(source: 'operator' | 'web') {
    try {
      const res = await fetch(`/api/metrics${source === 'operator' ? '?source=operator' : ''}`, { cache: 'no-store' })
      const text = await res.text()
      if (source === 'operator') setOperatorMetrics(text)
      else setWebMetrics(text)
    } catch (e) {
      toast.error('Failed to fetch raw metrics')
    }
  }

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Gauge className="h-6 w-6 text-primary" /> Observability
          </h2>
          <p className="text-sm text-muted-foreground mt-1">Loading metrics…</p>
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (!summary) return null

  const op = summary.operator
  const g = summary.gauges
  const trendData = summary.trend.days.map((d) => ({
    date: d.date.slice(5), // MM-DD
    success: d.success,
    failed: d.failed,
    cancelled: d.cancelled,
    running: d.running,
  }))

  const jobsByStatusData = Object.entries(summary.breakdowns.jobsByStatus).map(([k, v]) => ({
    name: k,
    value: v,
    color: STATUS_COLORS[k] || '#a1a1aa',
  }))
  const logLevelsData = Object.entries(summary.breakdowns.logLinesByLevel).map(([k, v]) => ({
    name: k,
    value: v,
    color: LEVEL_COLORS[k] || '#a1a1aa',
  }))
  const usersByRoleData = Object.entries(summary.breakdowns.usersByRole).map(([k, v]) => ({
    name: k,
    value: v,
    color: ROLE_COLORS[k] || '#a1a1aa',
  }))

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Gauge className="h-6 w-6 text-primary" /> Observability
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Prometheus metrics from the operator and web app. Scrape endpoints are exposed at <code className="text-xs">/metrics</code> (operator :3030) and <code className="text-xs">/api/metrics</code> (web :3000).
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {settings?.prometheusUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={settings.prometheusUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> Prometheus
              </a>
            </Button>
          )}
          {settings?.grafanaUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={settings.grafanaUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> Grafana
              </a>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {/* Operator status banner */}
      <Card className={cn('border-l-4', op.up ? 'border-l-emerald-500' : 'border-l-red-500')}>
        <CardContent className="p-4 flex items-center gap-4 flex-wrap">
          <div className={cn('flex h-10 w-10 items-center justify-center rounded-lg', op.up ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600')}>
            {op.up ? <Server className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-sm font-semibold">
              Operator {op.up ? 'online' : 'offline'}
            </div>
            <div className="text-xs text-muted-foreground">
              {op.simulate === true ? 'Simulation mode (no real OpenShift cluster)' : op.simulate === false ? 'Connected to OpenShift cluster' : 'Status unknown'}
            </div>
          </div>
          <div className="flex gap-2 flex-wrap text-xs">
            <StatusPill label="Metrics" ok={!!op.metricsEnabled} />
            <StatusPill label="Logs PVC" ok={!!op.logsPvcMounted} />
            <StatusPill label="K8s" ok={!!op.k8sAvailable} />
            {op.renovateImage && <Badge variant="outline" className="font-mono text-[10px]">{op.renovateImage}</Badge>}
            {op.namespace && <Badge variant="outline" className="font-mono text-[10px]">ns: {op.namespace}</Badge>}
          </div>
        </CardContent>
      </Card>

      {/* KPI cards */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Kpi
          icon={<TrendingUp className="h-5 w-5" />}
          tint="emerald"
          label="Success rate"
          value={`${g.successRate}%`}
          sub={`${g.success24h} ok / ${g.failed24h} failed · 24h`}
        />
        <Kpi
          icon={<Clock className="h-5 w-5" />}
          tint="sky"
          label="Avg duration"
          value={formatDuration(g.avgDurationMs)}
          sub={`p95: ${formatDuration(g.p95DurationMs)}`}
        />
        <Kpi
          icon={<Package className="h-5 w-5" />}
          tint="violet"
          label="Packages updated"
          value={g.packagesUpdated14d.toLocaleString()}
          sub="last 14 days"
        />
        <Kpi
          icon={<GitPullRequest className="h-5 w-5" />}
          tint="amber"
          label="PRs created"
          value={g.prsCreated14d.toLocaleString()}
          sub="last 14 days"
        />
      </div>

      {/* Secondary KPIs */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 lg:grid-cols-6">
        <MiniKpi icon={<Activity className="h-4 w-4" />} label="Running jobs" value={g.runningJobs} />
        <MiniKpi icon={<Boxes className="h-4 w-4" />} label="Active repos" value={g.activeRepos} />
        <MiniKpi icon={<Users className="h-4 w-4" />} label="Users" value={g.totalUsers} />
        <MiniKpi icon={<Activity className="h-4 w-4" />} label="Total jobs" value={g.totalJobs} />
        <MiniKpi icon={<Server className="h-4 w-4" />} label="Log lines" value={g.totalLogLines.toLocaleString()} />
        <MiniKpi icon={<Clock className="h-4 w-4" />} label="Jobs 24h" value={g.jobs24h} />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Trend (full width on top) */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Job activity — last 14 days</CardTitle>
            <CardDescription>Daily Renovate runs by outcome</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={trendData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="gSuccess" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gFailed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} className="text-muted-foreground" />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} className="text-muted-foreground" />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                />
                <Area type="monotone" dataKey="success" stroke="#10b981" strokeWidth={2} fill="url(#gSuccess)" name="Success" />
                <Area type="monotone" dataKey="failed" stroke="#ef4444" strokeWidth={2} fill="url(#gFailed)" name="Failed" />
                <Area type="monotone" dataKey="running" stroke="#0ea5e9" strokeWidth={1.5} fill="none" name="Running" />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Jobs by status (pie) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Jobs by status</CardTitle>
            <CardDescription>All-time distribution</CardDescription>
          </CardHeader>
          <CardContent>
            {jobsByStatusData.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={jobsByStatusData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={2}>
                    {jobsByStatusData.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Log levels (pie) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Log lines by level</CardTitle>
            <CardDescription>From persisted JobLog</CardDescription>
          </CardHeader>
          <CardContent>
            {logLevelsData.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={logLevelsData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={2}>
                    {logLevelsData.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Users by role (bar) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Users by role</CardTitle>
            <CardDescription>RBAC distribution</CardDescription>
          </CardHeader>
          <CardContent>
            {usersByRoleData.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={usersByRoleData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {usersByRoleData.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Raw metrics tabs */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Raw Prometheus exposition</CardTitle>
          <CardDescription>
            The exact text a Prometheus scraper receives. Operator: <code className="text-xs">/metrics</code> on :3030 · Web: <code className="text-xs">/api/metrics</code> on :3000.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="operator" onValueChange={(v) => loadRawMetrics(v as 'operator' | 'web')}>
            <TabsList>
              <TabsTrigger value="operator" onClick={() => loadRawMetrics('operator')}>Operator /metrics</TabsTrigger>
              <TabsTrigger value="web" onClick={() => loadRawMetrics('web')}>Web /api/metrics</TabsTrigger>
            </TabsList>
            <TabsContent value="operator">
              <RawMetrics source="operator" />
            </TabsContent>
            <TabsContent value="web">
              <RawMetrics source="web" />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Example PromQL */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Example PromQL queries</CardTitle>
          <CardDescription>Use these in Prometheus or Grafana</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {[
            { q: 'rate(renovate_jobs_total{status="success"}[5m])', d: 'Successful jobs per second' },
            { q: 'renovate_jobs_active', d: 'Currently running jobs' },
            { q: 'histogram_quantile(0.95, sum(rate(renovate_job_duration_seconds_bucket[5m])) by (le))', d: 'p95 job duration' },
            { q: 'sum by (level) (rate(renovate_logs_lines_total[5m]))', d: 'Log lines/sec by level (operator)' },
            { q: 'renovate_repositories_total_all', d: 'Total repos in autodiscover filter (web)' },
            { q: 'renovate_job_log_lines_total', d: 'Persisted log lines (web)' },
          ].map((row, i) => (
            <div key={i} className="rounded-md border bg-muted/30 p-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <code className="text-[11px] font-mono block truncate">{row.q}</code>
                <div className="text-[11px] text-muted-foreground mt-0.5">{row.d}</div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 shrink-0"
                onClick={() => { navigator.clipboard.writeText(row.q); toast.success('Copied') }}
              >
                Copy
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

function Kpi({ icon, label, value, sub, tint }: { icon: React.ReactNode; label: string; value: string; sub?: string; tint: 'emerald' | 'sky' | 'violet' | 'amber' }) {
  const tints: Record<string, string> = {
    emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  }
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</span>
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tints[tint]}`}>{icon}</span>
        </div>
        <div className="mt-2 text-2xl font-bold tabular-nums">{value}</div>
        {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
      </CardContent>
    </Card>
  )
}

function MiniKpi({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          {icon}
          <span className="text-[10px] uppercase tracking-wide">{label}</span>
        </div>
        <div className="text-lg font-bold tabular-nums mt-1">{value}</div>
      </CardContent>
    </Card>
  )
}

function StatusPill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className={cn(
      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
      ok ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300/60' : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 border-zinc-300/60',
    )}>
      {ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
      {label}
    </span>
  )
}

function EmptyChart() {
  return (
    <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
      No data yet
    </div>
  )
}

function RawMetrics({ source }: { source: 'operator' | 'web' }) {
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    fetch(`/api/metrics${source === 'operator' ? '?source=operator' : ''}`, { cache: 'no-store', signal: controller.signal })
      .then((r) => r.text())
      .then((t) => { if (active) { setText(t); setLoading(false) } })
      .catch(() => { if (active) { setText('# failed to load metrics'); setLoading(false) } })
    return () => { active = false; controller.abort() }
  }, [source])

  return (
    <div className="relative">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-card/60 z-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}
      <div className="flex items-center justify-between mb-2">
        <Badge variant="outline" className="font-mono text-[10px]">
          {source === 'operator' ? 'GET :3030/metrics' : 'GET :3000/api/metrics'}
        </Badge>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => navigator.clipboard.writeText(text)}>
            Copy
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
            <a href={source === 'operator' ? '/api/metrics?source=operator' : '/api/metrics'} target="_blank" rel="noreferrer">
              Open <ExternalLink className="h-3 w-3" />
            </a>
          </Button>
        </div>
      </div>
      <pre className="log-terminal rounded-md bg-zinc-950 text-zinc-100 p-3 h-72 overflow-y-auto scroll-thin border">
{text || '# loading…'}
      </pre>
    </div>
  )
}
