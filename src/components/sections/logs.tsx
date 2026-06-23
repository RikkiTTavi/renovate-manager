'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import {
  ScrollText, RefreshCw, Search, Download, Loader2, Terminal,
  Filter, Trash2, HardDrive, Database, AlertCircle, X, Sparkles,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui/tabs'
import { api, ApiError, type LogLine, type SessionUser, type JobStatus } from '@/lib/client'
import { ROLE_RANK, type Role } from '@/lib/rbac'
import { StatusBadge, LogLevelBadge, LOG_LEVEL_STYLE, relativeTime, formatDateTime } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import ReactMarkdown from 'react-markdown'
import type { Section } from '@/components/app-shell'

const ALL_LEVELS = ['INFO', 'DEBUG', 'WARN', 'ERROR', 'FATAL', 'TRACE'] as const

export function LogsSection({
  user, onNavigate,
}: {
  user: SessionUser
  onNavigate: (s: Section) => void
}) {
  const isAdmin = user.role === 'ADMIN'
  const [lines, setLines] = useState<LogLine[]>([])
  const [levelCounts, setLevelCounts] = useState<Record<string, number>>({})
  const [total, setTotal] = useState(0)
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [activeLevels, setActiveLevels] = useState<Set<string>>(new Set())
  const [repoFilter, setRepoFilter] = useState<string>('all')
  const [limit, setLimit] = useState(500)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [cleaningUp, setCleaningUp] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.logs({
        q: search || undefined,
        levels: activeLevels.size ? Array.from(activeLevels) : undefined,
        repositoryId: repoFilter !== 'all' ? repoFilter : undefined,
        limit,
      })
      setLines(res.lines)
      setLevelCounts(res.levelCounts)
      setTotal(res.total)
      setTruncated(res.truncated)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load logs')
    } finally {
      setLoading(false)
    }
  }, [search, activeLevels, repoFilter, limit])

  useEffect(() => {
    const t = setTimeout(load, 250) // debounce search
    return () => clearTimeout(t)
  }, [load])

  useEffect(() => {
    if (!autoRefresh) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [autoRefresh, load])

  function toggleLevel(level: string) {
    setActiveLevels((prev) => {
      const next = new Set(prev)
      if (next.has(level)) next.delete(level)
      else next.add(level)
      return next
    })
  }

  function download() {
    const text = lines
      .map((l) => `${l.ts}\t${l.level}\t[${l.job?.repository?.fullName || l.jobId.slice(0, 8)}]\t${l.message}`)
      .join('\n')
    const blob = new Blob([text], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `renovate-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Logs downloaded')
  }

  async function handleCleanup() {
    setCleaningUp(true)
    try {
      const res = await api.cleanupLogs()
      toast.success(`Deleted ${res.deletedLines} log lines`, {
        description: `Retention: ${res.retentionDays} days · cleared ${res.clearedJobs} old job logs`,
      })
      load()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Cleanup failed')
    } finally {
      setCleaningUp(false)
    }
  }

  const filteredLines = useMemo(() => {
    return lines
  }, [lines])

  const selectedJobLines = useMemo(() => {
    if (!selectedJobId) return null
    return lines.filter((l) => l.jobId === selectedJobId)
  }, [lines, selectedJobId])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ScrollText className="h-6 w-6 text-primary" />
            Logs
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Searchable log explorer across all Renovate jobs. Logs are persisted from the operator (pod stream or PVC) and aged out by retention.
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={download} disabled={lines.length === 0}>
            <Download className="h-4 w-4" /> Export
          </Button>
          {isAdmin && (
            <Button variant="outline" size="sm" onClick={handleCleanup} disabled={cleaningUp}>
              {cleaningUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Run retention
            </Button>
          )}
        </div>
      </div>

      {/* Level summary */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {ALL_LEVELS.map((lvl) => {
          const count = levelCounts[lvl] || 0
          const active = activeLevels.has(lvl)
          return (
            <button
              key={lvl}
              onClick={() => toggleLevel(lvl)}
              className={cn(
                'rounded-lg border p-2.5 text-left transition-all hover:shadow-sm',
                active ? 'ring-2 ring-primary ring-offset-1' : '',
                LOG_LEVEL_STYLE[lvl]?.split(' ').filter(c => c.startsWith('bg-') || c.startsWith('dark:bg-')).join(' '),
              )}
            >
              <div className="text-[10px] font-mono uppercase opacity-70">{lvl}</div>
              <div className="text-lg font-bold tabular-nums">{count.toLocaleString()}</div>
            </button>
          )
        })}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search log messages…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2 top-2 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Select value={repoFilter} onValueChange={setRepoFilter}>
            <SelectTrigger className="w-[200px]"><SelectValue placeholder="All repositories" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All repositories</SelectItem>
            </SelectContent>
          </Select>
          <Select value={String(limit)} onValueChange={(v) => setLimit(Number(v))}>
            <SelectTrigger className="w-[120px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="200">200 lines</SelectItem>
              <SelectItem value="500">500 lines</SelectItem>
              <SelectItem value="1000">1000 lines</SelectItem>
              <SelectItem value="2000">2000 lines</SelectItem>
            </SelectContent>
          </Select>
          <label className="flex items-center gap-2 text-xs cursor-pointer ml-auto">
            <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} />
            Auto-refresh (5s)
          </label>
          <Badge variant="secondary" className="text-xs">
            {total.toLocaleString()} total{truncated ? ' · truncated' : ''}
          </Badge>
        </CardContent>
      </Card>

      {/* Active filters */}
      {activeLevels.size > 0 && (
        <div className="flex items-center gap-2 text-xs">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">Levels:</span>
          {Array.from(activeLevels).map((l) => (
            <Badge key={l} variant="outline" className={cn('gap-1 cursor-pointer', LOG_LEVEL_STYLE[l])} onClick={() => toggleLevel(l)}>
              {l} <X className="h-3 w-3" />
            </Badge>
          ))}
          <button className="text-muted-foreground hover:text-foreground underline" onClick={() => setActiveLevels(new Set())}>
            Clear all
          </button>
        </div>
      )}

      {/* Log viewer */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Terminal className="h-4 w-4 text-primary" /> Log stream
              </CardTitle>
              <CardDescription className="flex items-center gap-3 mt-1">
                <span className="flex items-center gap-1"><Database className="h-3 w-3" /> Persisted in DB</span>
                <span className="flex items-center gap-1"><HardDrive className="h-3 w-3" /> Source: PVC / pod stream</span>
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 space-y-1.5">
              {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}
            </div>
          ) : filteredLines.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <AlertCircle className="h-8 w-8 text-muted-foreground/40 mb-2" />
              <div className="text-sm font-medium">No log lines match your filters</div>
              <div className="text-xs text-muted-foreground mt-1">
                {total === 0 ? 'Trigger a job to generate logs.' : 'Try widening your search.'}
              </div>
            </div>
          ) : (
            <div className="max-h-[560px] overflow-y-auto scroll-thin">
              <table className="w-full text-xs">
                <tbody>
                  {filteredLines.map((l) => (
                    <tr
                      key={l.id}
                      className="border-b border-border/40 hover:bg-muted/40 cursor-pointer"
                      onClick={() => setSelectedJobId(l.jobId)}
                    >
                      <td className="px-2 py-1 whitespace-nowrap text-muted-foreground font-mono text-[10px] align-top w-[140px]">
                        {new Date(l.ts).toLocaleTimeString()}
                      </td>
                      <td className="px-2 py-1 align-top w-[70px]">
                        <LogLevelBadge level={l.level} />
                      </td>
                      <td className="px-2 py-1 align-top w-[200px] text-muted-foreground truncate">
                        {l.job?.repository?.fullName || l.jobId.slice(0, 8)}
                      </td>
                      <td className="px-2 py-1 align-top font-mono break-all">
                        {l.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Per-job log drawer (dialog) */}
      {selectedJobId && selectedJobLines && (
        <JobLogDialog
          jobId={selectedJobId}
          lines={selectedJobLines}
          onClose={() => setSelectedJobId(null)}
          onNavigate={onNavigate}
        />
      )}
    </div>
  )
}

function JobLogDialog({
  jobId, lines, onClose, onNavigate,
}: {
  jobId: string
  lines: LogLine[]
  onClose: () => void
  onNavigate: (s: Section) => void
}) {
  const repo = lines[0]?.job?.repository?.fullName || 'unknown'
  const status = lines[0]?.job?.status
  const [explaining, setExplaining] = useState(false)
  const [explanation, setExplanation] = useState<string | null>(null)

  async function handleExplain() {
    setExplaining(true)
    try {
      const res = await api.explainJob(jobId)
      setExplanation(res.explanation)
    } catch {
      toast.error('AI explanation failed')
    } finally {
      setExplaining(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-card border rounded-t-xl sm:rounded-xl w-full sm:max-w-4xl max-h-[85vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b">
          <div>
            <div className="text-sm font-semibold flex items-center gap-2">
              {repo}
              {status && <StatusBadge status={status as JobStatus} />}
            </div>
            <div className="text-xs text-muted-foreground font-mono">{jobId}</div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleExplain} disabled={explaining || lines.length === 0}>
              {explaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-primary" />}
              Explain
            </Button>
            <Button variant="outline" size="sm" onClick={() => { onClose(); onNavigate('jobs') }}>
              Open in Jobs
            </Button>
            <Button variant="ghost" size="icon" onClick={onClose}><X className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto scroll-thin p-3 bg-zinc-950">
          <pre className="log-terminal text-zinc-100">
{lines.map((l) => `[${new Date(l.ts).toLocaleTimeString()}] ${l.level.padEnd(5)} ${l.message}`).join('\n')}
          </pre>
          {explanation && (
            <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium flex items-center gap-1.5 text-primary">
                  <Sparkles className="h-3.5 w-3.5" /> AI explanation
                </span>
                <button className="text-muted-foreground hover:text-foreground" onClick={() => setExplanation(null)}>
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="prose prose-sm dark:prose-invert max-w-none text-sm leading-relaxed [&_p]:my-1 [&_ul]:my-1 [&_li]:my-0.5 text-zinc-200">
                <ReactMarkdown>{explanation}</ReactMarkdown>
              </div>
            </div>
          )}
        </div>
        <div className="p-3 border-t flex items-center justify-between text-xs text-muted-foreground">
          <span>{lines.length} lines</span>
          <span>Source: {lines[0]?.job ? 'persisted' : 'unknown'}</span>
        </div>
      </div>
    </div>
  )
}
