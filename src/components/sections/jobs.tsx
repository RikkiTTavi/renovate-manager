'use client'

import { useEffect, useState, useRef, useMemo } from 'react'
import {
  PlayCircle, RefreshCw, Search, Loader2, XCircle, Terminal,
  GitPullRequest, Clock, FileJson, Play, ChevronDown, ChevronRight,
  Sparkles, Send,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { api, ApiError, type Job, type Repository, type SessionUser, type JobStatus } from '@/lib/client'
import { ROLE_RANK, type Role } from '@/lib/rbac'
import { StatusBadge, relativeTime, formatDateTime, formatDuration } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import ReactMarkdown from 'react-markdown'

const STATUS_OPTIONS: Array<{ value: 'all' | JobStatus; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'RUNNING', label: 'Running' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export function JobsSection({ user }: { user: SessionUser }) {
  const canTrigger = ROLE_RANK[user.role] >= ROLE_RANK['OPERATIONS']
  const [jobs, setJobs] = useState<Job[]>([])
  const [repos, setRepos] = useState<Repository[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | JobStatus>('all')
  const [selected, setSelected] = useState<Job | null>(null)
  const [triggerOpen, setTriggerOpen] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const [j, r] = await Promise.all([api.jobs({ limit: 100 }), api.repositories()])
      setJobs(j.jobs)
      setRepos(r.repositories)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load jobs')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
    const t = setInterval(load, 10000)
    return () => clearInterval(t)
  }, [])

  const filtered = useMemo(() => {
    return jobs.filter((j) => {
      if (statusFilter !== 'all' && j.status !== statusFilter) return false
      if (search) {
        const q = search.toLowerCase()
        if (!j.repository?.fullName.toLowerCase().includes(q) && !j.id.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [jobs, search, statusFilter])

  function onTriggered() {
    setTriggerOpen(false)
    load()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PlayCircle className="h-6 w-6 text-primary" />
            Renovate Jobs
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Trigger and monitor Renovate runs. Jobs execute in your OpenShift cluster via the operator.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          {canTrigger && (
            <Dialog open={triggerOpen} onOpenChange={setTriggerOpen}>
              <DialogTrigger asChild>
                <Button size="sm"><Play className="h-4 w-4" /> Trigger job</Button>
              </DialogTrigger>
              <TriggerJobDialog repos={repos} onDone={onTriggered} />
            </Dialog>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search by repo or job id…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
            <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Badge variant="secondary" className="ml-auto">{filtered.length} jobs</Badge>
        </CardContent>
      </Card>

      {/* Table + detail */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Job history</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">No jobs found.</div>
            ) : (
              <div className="max-h-[600px] overflow-y-auto scroll-thin divide-y">
                {filtered.map((j) => (
                  <button
                    key={j.id}
                    onClick={() => setSelected(j)}
                    className={cn(
                      'flex items-center gap-3 w-full p-3 text-left hover:bg-muted/40 transition-colors',
                      selected?.id === j.id && 'bg-muted',
                    )}
                  >
                    <StatusBadge status={j.status} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{j.repository?.fullName || '—'}</div>
                      <div className="text-xs text-muted-foreground flex items-center gap-2">
                        <span>{relativeTime(j.createdAt)}</span>
                        {j.dryRun && <span className="text-amber-600">dry-run</span>}
                        {j.prCreated && <GitPullRequest className="h-3 w-3 text-emerald-600" />}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          {selected ? (
            <JobDetail job={selected} canCancel={canTrigger} onUpdate={(j) => setSelected(j)} />
          ) : (
            <CardContent className="py-20 text-center">
              <Terminal className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
              <div className="text-sm font-medium">Select a job to view details</div>
              <div className="text-xs text-muted-foreground mt-1">Logs, config, and run metadata appear here.</div>
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  )
}

function JobDetail({ job, canCancel, onUpdate }: { job: Job; canCancel: boolean; onUpdate: (j: Job) => void }) {
  const [logs, setLogs] = useState(job.logs || '')
  const [live, setLive] = useState(job.status === 'PENDING' || job.status === 'RUNNING')
  const [cancelling, setCancelling] = useState(false)
  const [showConfig, setShowConfig] = useState(false)
  const logRef = useRef<HTMLPreElement>(null)

  // AI explanation state
  const [explaining, setExplaining] = useState(false)
  const [explanation, setExplanation] = useState<string | null>(null)
  const [followUp, setFollowUp] = useState('')

  useEffect(() => {
    setLogs(job.logs || '')
    setLive(job.status === 'PENDING' || job.status === 'RUNNING')
  }, [job.id])

  // Poll for live status + logs
  useEffect(() => {
    if (!live) return
    let stop = false
    const poll = async () => {
      try {
        const [j, l] = await Promise.all([api.job(job.id), api.jobLogs(job.id)])
        if (stop) return
        setLogs(l.logs || '')
        onUpdate(j.job)
        if (j.job.status !== 'PENDING' && j.job.status !== 'RUNNING') {
          setLive(false)
        }
      } catch {
        /* ignore transient errors */
      }
    }
    poll()
    const t = setInterval(poll, 2000)
    return () => { stop = true; clearInterval(t) }
  }, [live, job.id])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [logs])

  async function handleCancel() {
    setCancelling(true)
    try {
      await api.cancelJob(job.id)
      toast.success('Job cancelled')
      const j = await api.job(job.id)
      onUpdate(j.job)
      setLive(false)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Cancel failed')
    } finally {
      setCancelling(false)
    }
  }

  async function handleExplain(question?: string) {
    setExplaining(true)
    try {
      const res = await api.explainJob(job.id, question)
      setExplanation(res.explanation)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'AI explanation failed')
    } finally {
      setExplaining(false)
      setFollowUp('')
    }
  }

  return (
    <>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusBadge status={job.status} />
              {job.dryRun && <Badge variant="outline" className="text-amber-700 border-amber-300/60">dry-run</Badge>}
              <Badge variant="outline" className="text-muted-foreground">{job.trigger}</Badge>
            </div>
            <CardTitle className="text-base mt-2 truncate">{job.repository?.fullName}</CardTitle>
            <CardDescription className="font-mono text-xs">{job.id}</CardDescription>
          </div>
          {canCancel && live && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={handleCancel} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              Cancel
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Meta grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <Meta label="Branch" value={job.branch || '—'} />
          <Meta label="Duration" value={formatDuration(job.durationMs)} />
          <Meta label="Started" value={relativeTime(job.startedAt)} />
          <Meta label="Finished" value={relativeTime(job.completedAt)} />
          <Meta label="Triggered by" value={job.triggeredBy?.displayName || 'system'} />
          <Meta label="Packages updated" value={String(job.packagesUpdated ?? 0)} />
          <Meta label="PR created" value={job.prCreated ? 'Yes' : 'No'} />
          <Meta label="Renovate" value={job.renovateVersion || '—'} />
        </div>

        {job.prUrl && (
          <a href={job.prUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <GitPullRequest className="h-4 w-4" /> View pull request
          </a>
        )}

        {job.errorMessage && (
          <div className="rounded-md border border-red-300/60 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800 dark:text-red-300">
            <strong>Error:</strong> {job.errorMessage}
          </div>
        )}

        {/* Config toggle */}
        <button
          onClick={() => setShowConfig((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {showConfig ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <FileJson className="h-3.5 w-3.5" /> Effective renovate config
        </button>
        {showConfig && job.configSnapshot && (
          <pre className="rounded-md bg-muted/60 p-3 text-[11px] font-mono overflow-x-auto scroll-thin max-h-48">
{JSON.stringify(job.configSnapshot, null, 2)}
          </pre>
        )}

        {/* Logs terminal */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" /> Logs
              {live && <span className="flex items-center gap-1 text-emerald-600"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" /> live</span>}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5"
              onClick={() => handleExplain()}
              disabled={explaining || !logs.trim()}
              title="Let the local AI explain these logs"
            >
              {explaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-primary" />}
              Explain
            </Button>
          </div>
          <pre
            ref={logRef}
            className="log-terminal rounded-md bg-zinc-950 text-zinc-100 p-3 h-72 overflow-y-auto scroll-thin border"
          >
{logs || '(no logs yet)'}
          </pre>

          {/* AI explanation panel */}
          {explanation && (
            <div className="mt-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium flex items-center gap-1.5 text-primary">
                  <Sparkles className="h-3.5 w-3.5" /> AI explanation
                </span>
                <button
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setExplanation(null)}
                  aria-label="Dismiss explanation"
                >
                  <XCircle className="h-4 w-4" />
                </button>
              </div>
              <div className="prose prose-sm dark:prose-invert max-w-none text-sm leading-relaxed [&_p]:my-1 [&_ul]:my-1 [&_li]:my-0.5 [&_strong]:text-foreground">
                <ReactMarkdown>{explanation}</ReactMarkdown>
              </div>
              {/* Follow-up question */}
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => { e.preventDefault(); if (followUp.trim()) handleExplain(followUp.trim()) }}
              >
                <Input
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="Ask a follow-up question about these logs…"
                  className="h-8 text-xs"
                  disabled={explaining}
                />
                <Button type="submit" size="sm" className="h-8 px-2" disabled={explaining || !followUp.trim()}>
                  {explaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </Button>
              </form>
            </div>
          )}
        </div>
      </CardContent>
    </>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm font-medium truncate">{value}</div>
    </div>
  )
}

function TriggerJobDialog({
  repos, onDone,
}: {
  repos: Repository[]
  onDone: () => void
}) {
  const activeRepos = repos.filter((r) => r.active)
  const [repoId, setRepoId] = useState('')
  const [dryRun, setDryRun] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (!repoId) {
      toast.error('Select a repository')
      return
    }
    setBusy(true)
    try {
      const res = await api.triggerJob({ repositoryId: repoId, dryRun })
      toast.success(`Job started${dryRun ? ' (dry-run)' : ''}`, { description: res.job.id })
      onDone()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to trigger job')
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Trigger Renovate job</DialogTitle>
        <DialogDescription>
          Start a manual Renovate run on a repository in the autodiscover filter. The operator will launch a Kubernetes Job in OpenShift.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label>Repository</Label>
          <Select value={repoId} onValueChange={setRepoId}>
            <SelectTrigger><SelectValue placeholder={activeRepos.length ? 'Select a repository' : 'No active repositories'} /></SelectTrigger>
            <SelectContent>
              {activeRepos.map((r) => (
                <SelectItem key={r.id} value={r.id}>{r.fullName}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox checked={dryRun} onCheckedChange={(v) => setDryRun(v === true)} />
          Dry-run (no PRs created — preview what would change)
        </label>
        <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground flex gap-2">
          <Clock className="h-4 w-4 shrink-0 mt-0.5" />
          The job runs the onboarding-list's renovate config. You can monitor progress in the Jobs view.
        </div>
      </div>
      <DialogFooter>
        <Button onClick={submit} disabled={busy || !repoId}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Start job
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
