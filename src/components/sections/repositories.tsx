'use client'

import { useEffect, useState, useMemo } from 'react'
import {
  Plus, Trash2, Play, RefreshCw, Search, FolderGit2, GitPullRequest,
  Loader2, Power, ExternalLink, Filter,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { api, ApiError, type Repository, type OnboardingList, type SessionUser } from '@/lib/client'
import { ROLE_RANK, type Role } from '@/lib/rbac'
import { StatusBadge, listColor, relativeTime, formatDateTime } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

export function RepositoriesSection({ user }: { user: SessionUser }) {
  const isAdmin = user.role === 'ADMIN'
  const canTrigger = ROLE_RANK[user.role] >= ROLE_RANK['OPERATIONS']
  const [repos, setRepos] = useState<Repository[]>([])
  const [lists, setLists] = useState<OnboardingList[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [listFilter, setListFilter] = useState<string>('all')
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Repository | null>(null)
  const [triggeringId, setTriggeringId] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [r, l] = await Promise.all([api.repositories(), api.onboardingLists()])
      setRepos(r.repositories)
      setLists(l.onboardingLists)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load repositories')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const filtered = useMemo(() => {
    return repos.filter((r) => {
      if (search && !r.fullName.toLowerCase().includes(search.toLowerCase())) return false
      if (listFilter !== 'all' && r.onboardingList?.id !== listFilter) return false
      if (activeFilter === 'active' && !r.active) return false
      if (activeFilter === 'inactive' && r.active) return false
      return true
    })
  }, [repos, search, listFilter, activeFilter])

  async function handleToggleActive(repo: Repository, value: boolean) {
    try {
      const res = await api.updateRepository(repo.id, { active: value })
      setRepos((prev) => prev.map((r) => (r.id === repo.id ? { ...r, active: res.repository.active } : r)))
      toast.success(`${repo.fullName} ${value ? 'enabled' : 'disabled'} in autodiscover filter`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Update failed')
    }
  }

  async function handleChangeList(repo: Repository, listId: string) {
    try {
      const res = await api.updateRepository(repo.id, { onboardingListId: listId === 'none' ? null : listId })
      setRepos((prev) => prev.map((r) => (r.id === repo.id ? { ...r, onboardingList: (res.repository as any).onboardingList } : r)))
      toast.success('Onboarding list updated')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Update failed')
    }
  }

  async function handleTrigger(repo: Repository, dryRun: boolean) {
    setTriggeringId(repo.id)
    try {
      const res = await api.triggerJob({ repositoryId: repo.id, dryRun })
      toast.success(`Renovate job started${dryRun ? ' (dry-run)' : ''}`, { description: `Job ${res.job.id.slice(0, 8)}` })
      load()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to trigger job')
    } finally {
      setTriggeringId(null)
    }
  }

  async function handleRemove() {
    if (!removeTarget) return
    try {
      await api.deleteRepository(removeTarget.id)
      setRepos((prev) => prev.filter((r) => r.id !== removeTarget.id))
      toast.success(`${removeTarget.fullName} removed from the autodiscover filter`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Remove failed')
    } finally {
      setRemoveTarget(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Filter className="h-6 w-6 text-primary" />
            Autodiscover Filter
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Only repositories in this list receive PRs from Renovate.{' '}
            {isAdmin ? 'Add or remove repos to control what Renovate handles.' : 'Read-only view.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          {isAdmin && (
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" /> Add repository
                </Button>
              </DialogTrigger>
              <AddRepositoryDialog lists={lists} onAdded={() => { load(); setAddOpen(false) }} />
            </Dialog>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search repositories (workspace/repo)…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select value={listFilter} onValueChange={setListFilter}>
            <SelectTrigger className="w-[180px]"><SelectValue placeholder="All lists" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All onboarding lists</SelectItem>
              {lists.map((l) => (
                <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
              ))}
              <SelectItem value="none">No list assigned</SelectItem>
            </SelectContent>
          </Select>
          <Select value={activeFilter} onValueChange={(v) => setActiveFilter(v as any)}>
            <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active only</SelectItem>
              <SelectItem value="inactive">Disabled only</SelectItem>
            </SelectContent>
          </Select>
          <Badge variant="secondary" className="ml-auto">{filtered.length} shown</Badge>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <FolderGit2 className="h-10 w-10 text-muted-foreground/40 mb-3" />
              <div className="text-sm font-medium">No repositories match your filters</div>
              <div className="text-xs text-muted-foreground mt-1">
                {repos.length === 0 ? 'Add a repository to get started.' : 'Try adjusting your search.'}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto scroll-thin">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Repository</TableHead>
                    <TableHead>Onboarding list</TableHead>
                    <TableHead className="w-[110px]">Active</TableHead>
                    <TableHead className="w-[130px]">Last job</TableHead>
                    <TableHead className="w-[110px]">Added</TableHead>
                    <TableHead className="text-right w-[200px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => {
                    const c = r.onboardingList ? listColor(r.onboardingList.color) : null
                    return (
                      <TableRow key={r.id} className={cn(!r.active && 'opacity-60')}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <FolderGit2 className="h-4 w-4 text-muted-foreground shrink-0" />
                            <div className="min-w-0">
                              <div className="font-medium text-sm truncate flex items-center gap-1.5">
                                {r.fullName}
                                <Badge variant="outline" className="text-[9px] uppercase font-mono px-1 py-0 h-4">{r.provider}</Badge>
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {r.baseBranch} · {r.onboarded ? 'onboarded' : 'not onboarded'}
                                {r.lastPrUrl && (
                                  <a href={r.lastPrUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-primary hover:underline">
                                    PR <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {isAdmin ? (
                            <Select
                              value={r.onboardingList?.id || 'none'}
                              onValueChange={(v) => handleChangeList(r, v)}
                            >
                              <SelectTrigger className="h-8 w-[170px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">— none —</SelectItem>
                                {lists.map((l) => (
                                  <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : r.onboardingList ? (
                            <Badge variant="outline" className={cn('gap-1.5', c?.text, c?.border)}>
                              <span className={cn('h-2 w-2 rounded-full', c?.dot)} />
                              {r.onboardingList.name}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {isAdmin ? (
                            <Switch checked={r.active} onCheckedChange={(v) => handleToggleActive(r, v)} aria-label="Toggle active" />
                          ) : (
                            <Badge variant={r.active ? 'default' : 'secondary'} className="text-xs">
                              {r.active ? 'Active' : 'Disabled'}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {r.lastJobStatus ? <StatusBadge status={r.lastJobStatus} /> : <span className="text-xs text-muted-foreground">—</span>}
                          <div className="text-[11px] text-muted-foreground mt-0.5">{relativeTime(r.lastJobAt)}</div>
                        </TableCell>
                        <TableCell>
                          <div className="text-xs">{r.addedBy?.displayName || '—'}</div>
                          <div className="text-[11px] text-muted-foreground">{relativeTime(r.addedAt)}</div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canTrigger && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8"
                                disabled={!r.active || triggeringId === r.id}
                                onClick={() => handleTrigger(r, false)}
                                title="Trigger Renovate run"
                              >
                                {triggeringId === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                                Run
                              </Button>
                            )}
                            {canTrigger && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2"
                                disabled={!r.active || triggeringId === r.id}
                                onClick={() => handleTrigger(r, true)}
                                title="Dry-run"
                              >
                                <Play className="h-3.5 w-3.5 opacity-50" />
                              </Button>
                            )}
                            {isAdmin && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2 text-destructive hover:text-destructive"
                                onClick={() => setRemoveTarget(r)}
                                title="Remove from filter"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Info banner */}
      {!isAdmin && (
        <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
          <Power className="h-4 w-4 inline mr-2" />
          You have read-only access. Only admins can add, remove, or reconfigure repositories in the autodiscover filter.
        </div>
      )}

      {/* Remove confirmation */}
      <AlertDialog open={!!removeTarget} onOpenChange={(o) => !o && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove repository from filter?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{removeTarget?.fullName}</span> will no longer receive PRs from Renovate.
              The repository and its job history remain, but it will be excluded from autodiscovery.
              You can re-add it later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function AddRepositoryDialog({
  lists, onAdded,
}: {
  lists: OnboardingList[]
  onAdded: () => void
}) {
  const [fullName, setFullName] = useState('')
  const [baseBranch, setBaseBranch] = useState('main')
  const [onboardingListId, setOnboardingListId] = useState<string>('')
  const [provider, setProvider] = useState<string>('bitbucket')
  const [busy, setBusy] = useState(false)

  const defaultList = lists.find((l) => l.isDefault)

  useEffect(() => {
    if (!onboardingListId && defaultList) setOnboardingListId(defaultList.id)
  }, [defaultList, onboardingListId])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!fullName.trim() || !fullName.includes('/')) {
      toast.error('Repository must be in the form workspace/repo')
      return
    }
    setBusy(true)
    try {
      await api.addRepository({
        fullName: fullName.trim(),
        provider,
        baseBranch: baseBranch.trim() || 'main',
        onboardingListId: onboardingListId || null,
      })
      toast.success(`${fullName.trim()} added to the autodiscover filter`)
      setFullName('')
      setBaseBranch('main')
      onAdded()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to add repository')
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Add repository to autodiscover filter</DialogTitle>
        <DialogDescription>
          Enter a repository as <code className="text-xs">workspace/repo-name</code> (or <code className="text-xs">org/repo</code> / <code className="text-xs">group/project</code>). Only listed repos receive Renovate PRs.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="fn">Repository full name</Label>
          <Input id="fn" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="acme-corp/web-portal" autoFocus />
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label>Git provider</Label>
            <Select value={provider} onValueChange={setProvider}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="bitbucket">Bitbucket</SelectItem>
                <SelectItem value="github">GitHub Enterprise</SelectItem>
                <SelectItem value="gitlab">GitLab</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bb">Base branch</Label>
            <Input id="bb" value={baseBranch} onChange={(e) => setBaseBranch(e.target.value)} placeholder="main" />
          </div>
          <div className="space-y-1.5">
            <Label>Onboarding list</Label>
            <Select value={onboardingListId} onValueChange={setOnboardingListId}>
              <SelectTrigger><SelectValue placeholder="Select a list" /></SelectTrigger>
              <SelectContent>
                {lists.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}{l.isDefault ? ' (default)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
          <GitPullRequest className="h-3.5 w-3.5 inline mr-1.5" />
          Renovate will open an onboarding PR using the selected list's configuration.
        </div>
        <DialogFooter>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Add to filter
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
