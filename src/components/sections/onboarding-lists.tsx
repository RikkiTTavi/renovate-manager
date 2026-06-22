'use client'

import { useEffect, useState } from 'react'
import {
  Plus, Pencil, Trash2, Copy, Check, ListChecks, FolderGit2, Loader2,
  GitPullRequest, MessageSquare, GitCommitHorizontal,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, ApiError, type OnboardingList, type SessionUser } from '@/lib/client'
import { listColor } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const COLORS = [
  { value: 'emerald', label: 'Emerald' },
  { value: 'amber', label: 'Amber' },
  { value: 'violet', label: 'Violet' },
  { value: 'sky', label: 'Sky' },
  { value: 'rose', label: 'Rose' },
  { value: 'slate', label: 'Slate' },
]

const PRESET_CONFIGS: Record<string, Record<string, unknown>> = {
  frontend: {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits', 'group:linters'],
    npm: { enabled: true },
    lockFileMaintenance: { enabled: true, schedule: ['before 4am on Monday'] },
    packageRules: [
      { matchDepTypes: ['devDependencies'], groupName: 'devDependencies' },
      { matchPackagePatterns: ['^eslint', '^prettier'], groupName: 'linters' },
    ],
  },
  backend: {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits'],
    pip: { enabled: true },
    packageRules: [{ matchManagers: ['pip_setup', 'pipenv', 'poetry'], groupName: 'python deps' }],
  },
  libraries: {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended', ':semanticCommits', ':semanticCommitTypeAll(chore)'],
    npm: { enabled: true },
    publishMode: 'true',
  },
  minimal: {
    $schema: 'https://docs.renovatebot.com/renovate-schema.json',
    extends: ['config:recommended'],
  },
}

export function OnboardingListsSection({ user }: { user: SessionUser }) {
  const isAdmin = user.role === 'ADMIN'
  const [lists, setLists] = useState<OnboardingList[]>([])
  const [loading, setLoading] = useState(true)
  const [editTarget, setEditTarget] = useState<OnboardingList | 'new' | null>(null)
  const [removeTarget, setRemoveTarget] = useState<OnboardingList | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const r = await api.onboardingLists()
      setLists(r.onboardingLists)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load onboarding lists')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function handleRemove() {
    if (!removeTarget) return
    try {
      await api.deleteOnboardingList(removeTarget.id)
      toast.success(`Deleted "${removeTarget.name}"`)
      setLists((prev) => prev.filter((l) => l.id !== removeTarget.id))
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Delete failed')
    } finally {
      setRemoveTarget(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ListChecks className="h-6 w-6 text-primary" />
            Onboarding Lists
          </h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Each list defines a distinct Renovate configuration and onboarding PR. Assign repositories to a list to control
            what their onboarding PR looks like and which managers/rules apply.
          </p>
        </div>
        {isAdmin && (
          <Button size="sm" onClick={() => setEditTarget('new')}>
            <Plus className="h-4 w-4" /> New list
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-56 w-full" />)}
        </div>
      ) : lists.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <ListChecks className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
            <div className="text-sm font-medium">No onboarding lists yet</div>
            <div className="text-xs text-muted-foreground mt-1">Create your first list to start assigning repositories.</div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {lists.map((l) => {
            const c = listColor(l.color)
            return (
              <Card key={l.id} className={cn('overflow-hidden border-l-4', c.border)}>
                <div className={cn('h-1.5', c.dot)} />
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-base flex items-center gap-2">
                          <span className={cn('h-2.5 w-2.5 rounded-full', c.dot)} />
                          {l.name}
                        </CardTitle>
                        {l.isDefault && <Badge variant="secondary" className="text-[10px]">default</Badge>}
                      </div>
                      <CardDescription className="mt-1">{l.description || 'No description'}</CardDescription>
                    </div>
                    {isAdmin && (
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setEditTarget(l)} title="Edit">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setRemoveTarget(l)} title="Delete">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <MiniStat icon={<FolderGit2 className="h-3.5 w-3.5" />} label="Repos" value={l.repositoryCount ?? 0} />
                    <MiniStat icon={<GitPullRequest className="h-3.5 w-3.5" />} label="PR title" value={l.prTitle ? 'custom' : 'default'} />
                    <MiniStat icon={<GitCommitHorizontal className="h-3.5 w-3.5" />} label="Commit" value={l.commitMessage ? 'custom' : 'default'} />
                  </div>
                  <div className="rounded-md bg-muted/40 p-2.5">
                    <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">renovate.json</div>
                    <pre className="text-[11px] leading-tight font-mono max-h-24 overflow-y-auto scroll-thin text-muted-foreground">
{JSON.stringify(l.renovateConfig, null, 2)}
                    </pre>
                  </div>
                  {l.prBody && (
                    <div className="text-xs text-muted-foreground flex items-start gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span className="line-clamp-2">{l.prBody}</span>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Edit / create dialog */}
      {editTarget && (
        <OnboardingListDialog
          target={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => { load(); setEditTarget(null) }}
        />
      )}

      {/* Remove confirmation */}
      <AlertDialog open={!!removeTarget} onOpenChange={(o) => !o && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete onboarding list?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{removeTarget?.name}</span> will be deleted.
              Repositories assigned to it will be moved to the default list (or unassigned).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border bg-card py-1.5">
      <div className="flex items-center justify-center gap-1 text-muted-foreground">{icon}<span className="text-[10px] uppercase tracking-wide">{label}</span></div>
      <div className="text-sm font-semibold mt-0.5">{value}</div>
    </div>
  )
}

function OnboardingListDialog({
  target, onClose, onSaved,
}: {
  target: OnboardingList | 'new'
  onClose: () => void
  onSaved: () => void
}) {
  const isNew = target === 'new'
  const existing = isNew ? null : target
  const [name, setName] = useState(existing?.name || '')
  const [description, setDescription] = useState(existing?.description || '')
  const [color, setColor] = useState(existing?.color || 'emerald')
  const [configText, setConfigText] = useState(
    JSON.stringify(existing?.renovateConfig || PRESET_CONFIGS.minimal, null, 2),
  )
  const [prTitle, setPrTitle] = useState(existing?.prTitle || '')
  const [prBody, setPrBody] = useState(existing?.prBody || '')
  const [commitMessage, setCommitMessage] = useState(existing?.commitMessage || '')
  const [isDefault, setIsDefault] = useState(existing?.isDefault || false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  function applyPreset(key: string) {
    setConfigText(JSON.stringify(PRESET_CONFIGS[key], null, 2))
  }

  async function save() {
    let config: Record<string, unknown>
    try {
      config = JSON.parse(configText)
    } catch {
      toast.error('renovate.json is not valid JSON')
      return
    }
    if (!name.trim()) {
      toast.error('Name is required')
      return
    }
    setBusy(true)
    try {
      const body = {
        name: name.trim(),
        description: description.trim() || null,
        color,
        renovateConfig: config,
        prTitle: prTitle.trim() || null,
        prBody: prBody.trim() || null,
        commitMessage: commitMessage.trim() || null,
        isDefault,
      }
      if (isNew) {
        await api.createOnboardingList(body)
        toast.success('Onboarding list created')
      } else if (existing) {
        await api.updateOnboardingList(existing.id, body)
        toast.success('Onboarding list updated')
      }
      onSaved()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto scroll-thin">
        <DialogHeader>
          <DialogTitle>{isNew ? 'Create onboarding list' : `Edit ${existing?.name}`}</DialogTitle>
          <DialogDescription>
            Define the renovate.json config and onboarding PR presentation for repositories assigned to this list.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="general">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="config">renovate.json</TabsTrigger>
            <TabsTrigger value="pr">Onboarding PR</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-4 mt-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Frontend Applications" />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="What kind of repos belong here?" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Color</Label>
                <Select value={color} onValueChange={setColor}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {COLORS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        <span className="flex items-center gap-2">
                          <span className={cn('h-2.5 w-2.5 rounded-full', listColor(c.value).dot)} />
                          {c.label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  Set as default for new repos
                </label>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="config" className="space-y-3 mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Presets:</span>
              {Object.entries(PRESET_CONFIGS).map(([k]) => (
                <Button key={k} variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyPreset(k)}>
                  {k}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs ml-auto"
                onClick={() => { navigator.clipboard.writeText(configText); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} Copy
              </Button>
            </div>
            <Textarea
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              rows={16}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">
              This JSON is sent to the Renovate runner as the repo's <code>renovate.json</code>. Validation runs on the operator.
            </p>
          </TabsContent>

          <TabsContent value="pr" className="space-y-4 mt-4">
            <div className="space-y-1.5">
              <Label>PR title</Label>
              <Input value={prTitle} onChange={(e) => setPrTitle(e.target.value)} placeholder="Configure Renovate for {{repositoryName}}" />
              <p className="text-xs text-muted-foreground">Leave empty for Renovate's default onboarding PR title.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Commit message</Label>
              <Input value={commitMessage} onChange={(e) => setCommitMessage(e.target.value)} placeholder="chore: configure Renovate" />
            </div>
            <div className="space-y-1.5">
              <Label>PR body (Markdown)</Label>
              <Textarea value={prBody} onChange={(e) => setPrBody(e.target.value)} rows={6} placeholder="Describe what this onboarding PR does…" />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {isNew ? 'Create list' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
