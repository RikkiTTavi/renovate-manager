'use client'

import { useEffect, useState } from 'react'
import {
  Settings as SettingsIcon, RefreshCw, Loader2, Save, Sliders,
  Container, GitBranch, Users, Clock, ShieldAlert, ScrollText, Gauge, ExternalLink,
  Fingerprint, Github, Gitlab, KeyRound, Building2, FileCog, Eye, ShieldCheck,
  Sparkles, CheckCircle2, XCircle, FlaskConical,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { api, ApiError, type Settings as SettingsT, type SessionUser } from '@/lib/client'
import { ROLE_RANK } from '@/lib/rbac'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

export function SettingsSection({ user }: { user: SessionUser }) {
  const isAdmin = user.role === 'ADMIN'
  const [settings, setSettings] = useState<SettingsT | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<SettingsT | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const r = await api.settings()
      setSettings(r.settings)
      setForm(r.settings)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function save() {
    if (!form) return
    setSaving(true)
    try {
      const r = await api.updateSettings(form)
      setSettings(r.settings)
      setForm(r.settings)
      toast.success('Settings saved')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const dirty = !!(form && settings && JSON.stringify(form) !== JSON.stringify(settings))

  function set<K extends keyof SettingsT>(key: K, value: SettingsT[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <SettingsIcon className="h-6 w-6 text-primary" />
            Settings
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Operator configuration, Bitbucket group mapping, and Renovate defaults.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          {isAdmin && dirty && (
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save changes
            </Button>
          )}
        </div>
      </div>

      {!isAdmin && (
        <div className="rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-800 dark:text-amber-200 flex gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          You have read-only access to settings. Only admins can modify these values.
        </div>
      )}

      {loading || !form ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-48 w-full" />)}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Bitbucket / auth */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><GitBranch className="h-4 w-4 text-primary" />Bitbucket & auth</CardTitle>
              <CardDescription>Workspace and group-to-role mapping</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Bitbucket workspace</Label>
                <Input value={form.bitbucketWorkspace} onChange={(e) => set('bitbucketWorkspace', e.target.value)} disabled={!isAdmin} />
              </div>
              <div className="space-y-1.5">
                <Label>Admin group slug</Label>
                <Input value={form.adminGroup} onChange={(e) => set('adminGroup', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">Members of this Bitbucket group get the <strong>Admin</strong> role.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Operations group slug</Label>
                <Input value={form.operationsGroup} onChange={(e) => set('operationsGroup', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">Members of this Bitbucket group get the <strong>Operations</strong> role.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Git platform</Label>
                <Input value={form.gitPlatform} onChange={(e) => set('gitPlatform', e.target.value)} disabled={!isAdmin} />
              </div>
            </CardContent>
          </Card>

          {/* Renovate execution */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><Container className="h-4 w-4 text-primary" />Renovate execution</CardTitle>
              <CardDescription>Image, schedule, and dry-run defaults</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Renovate image</Label>
                <Input value={form.renovateImage} onChange={(e) => set('renovateImage', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">Container image used for renovate Kubernetes Jobs.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Schedule (cron)</Label>
                <Input value={form.renovateSchedule} onChange={(e) => set('renovateSchedule', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">When the operator triggers scheduled runs.</p>
              </div>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <div className="text-sm font-medium">Dry-run by default</div>
                  <div className="text-xs text-muted-foreground">New manual jobs run in dry-run unless overridden.</div>
                </div>
                <Switch checked={form.dryRunDefault} onCheckedChange={(v) => set('dryRunDefault', v)} disabled={!isAdmin} />
              </div>
            </CardContent>
          </Card>

          {/* OpenShift target */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><Sliders className="h-4 w-4 text-primary" />OpenShift target</CardTitle>
              <CardDescription>Where renovate jobs run in the cluster</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Target namespace</Label>
                <Input value={form.targetNamespace} onChange={(e) => set('targetNamespace', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">The namespace where the operator creates renovate Job resources.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Service account</Label>
                <Input value={form.serviceAccount} onChange={(e) => set('serviceAccount', e.target.value)} disabled={!isAdmin} />
                <p className="text-xs text-muted-foreground">ServiceAccount the renovate pods run as.</p>
              </div>
            </CardContent>
          </Card>

          {/* Read-only summary */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><Users className="h-4 w-4 text-primary" />Role mapping</CardTitle>
              <CardDescription>How Bitbucket groups become roles</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <RoleRow color="emerald" title="Admin" desc={`Members of "${form.adminGroup}"`} />
              <RoleRow color="amber" title="Operations" desc={`Members of "${form.operationsGroup}"`} />
              <RoleRow color="slate" title="Read-only" desc="Everyone else who authenticates" />
              <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground flex gap-2">
                <Clock className="h-4 w-4 shrink-0 mt-0.5" />
                Role computation happens at sign-in. Changing group slugs only affects future logins.
              </div>
            </CardContent>
          </Card>

          {/* Log handling */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><ScrollText className="h-4 w-4 text-primary" />Log handling</CardTitle>
              <CardDescription>PVC ingestion + retention</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Logs PVC name</Label>
                <Input value={form.logsPvc} onChange={(e) => set('logsPvc', e.target.value)} disabled={!isAdmin} placeholder="renovate-logs" />
                <p className="text-xs text-muted-foreground">PVC the operator mounts read-only to read renovate log files. Leave empty to rely on pod log streaming only.</p>
              </div>
              <div className="space-y-1.5">
                <Label>PVC mount path</Label>
                <Input value={form.logsPvcMountPath} onChange={(e) => set('logsPvcMountPath', e.target.value)} disabled={!isAdmin} placeholder="/var/log/renovate" />
                <p className="text-xs text-muted-foreground">Where the operator expects to find <code>&lt;jobId&gt;.log</code> files.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Log retention (days)</Label>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={form.logRetentionDays}
                  onChange={(e) => set('logRetentionDays', Math.max(1, Math.min(365, Number(e.target.value) || 30)))}
                  disabled={!isAdmin}
                />
                <p className="text-xs text-muted-foreground">Structured log lines and raw job logs older than this are deleted automatically.</p>
              </div>
            </CardContent>
          </Card>

          {/* Observability */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2"><Gauge className="h-4 w-4 text-primary" />Observability</CardTitle>
              <CardDescription>Prometheus + Grafana links</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Prometheus URL</Label>
                <Input value={form.prometheusUrl} onChange={(e) => set('prometheusUrl', e.target.value)} disabled={!isAdmin} placeholder="https://prometheus.example.com" />
                <p className="text-xs text-muted-foreground">Shown as a link in the Observability dashboard. The <code>/metrics</code> endpoints are scraped by your Prometheus via the ServiceMonitor.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Grafana URL</Label>
                <Input value={form.grafanaUrl} onChange={(e) => set('grafanaUrl', e.target.value)} disabled={!isAdmin} placeholder="https://grafana.example.com" />
              </div>
              <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
                <div className="flex items-center justify-between">
                  <span>Operator metrics</span>
                  <a href="/api/metrics?source=operator" target="_blank" rel="noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5">
                    <code className="font-mono">:3030/metrics</code> <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="flex items-center justify-between">
                  <span>Web app metrics</span>
                  <a href="/api/metrics" target="_blank" rel="noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5">
                    <code className="font-mono">:3000/api/metrics</code> <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SAML / SSO */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base flex items-center gap-2"><Fingerprint className="h-4 w-4 text-primary" />SSO / SAML</CardTitle>
                  <CardDescription>Active Directory federation &amp; role mapping</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={form.samlEnabled ? 'default' : 'secondary'} className="text-[10px]">{form.samlEnabled ? 'ENABLED' : 'DISABLED'}</Badge>
                  <Switch checked={form.samlEnabled} onCheckedChange={(v) => set('samlEnabled', v)} disabled={!isAdmin} aria-label="Enable SAML" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>SP entity ID (issuer)</Label>
                <Input value={form.samlIssuer} onChange={(e) => set('samlIssuer', e.target.value)} disabled={!isAdmin} placeholder="https://renovate-operator.example.com/saml" />
              </div>
              <div className="space-y-1.5">
                <Label>IdP SSO URL (entry point)</Label>
                <Input value={form.samlEntryPoint} onChange={(e) => set('samlEntryPoint', e.target.value)} disabled={!isAdmin} placeholder="https://ad.example.com/adfs/ls/" />
              </div>
              <div className="space-y-1.5">
                <Label>IdP X.509 certificate (PEM)</Label>
                <Textarea value={form.samlCert} onChange={(e) => set('samlCert', e.target.value)} disabled={!isAdmin} rows={5} className="font-mono text-[11px]" placeholder={"-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>IdP entity ID (optional)</Label>
                  <Input value={form.samlIdpEntityId} onChange={(e) => set('samlIdpEntityId', e.target.value)} disabled={!isAdmin} />
                </div>
                <div className="space-y-1.5">
                  <Label>Groups attribute name</Label>
                  <Input value={form.samlGroupsAttribute} onChange={(e) => set('samlGroupsAttribute', e.target.value)} disabled={!isAdmin} placeholder="groups" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>AD groups → Admin (comma-separated)</Label>
                  <Input value={form.samlAdminGroups} onChange={(e) => set('samlAdminGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-admins, platform-eng" />
                </div>
                <div className="space-y-1.5">
                  <Label>AD groups → Operations (comma-separated)</Label>
                  <Input value={form.samlOperationsGroups} onChange={(e) => set('samlOperationsGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-ops" />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <div className="text-sm font-medium">Require signed assertions</div>
                  <div className="text-xs text-muted-foreground">Recommended in production. Disable only for testing with unsigned IdPs.</div>
                </div>
                <Switch checked={form.samlWantAssertionsSigned} onCheckedChange={(v) => set('samlWantAssertionsSigned', v)} disabled={!isAdmin} />
              </div>
              <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground flex items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0" />
                <span>
                  SP metadata URL for your IdP/AD admin:{' '}
                  <a href="/api/auth/saml/metadata" target="_blank" rel="noreferrer" className="text-primary hover:underline font-mono">/api/auth/saml/metadata</a>
                </span>
              </div>
            </CardContent>
          </Card>

          {/* GitHub Enterprise */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base flex items-center gap-2"><Github className="h-4 w-4 text-primary" />GitHub Enterprise</CardTitle>
                  <CardDescription>On-prem GitHub OAuth + team → role mapping</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={form.githubEnabled ? 'default' : 'secondary'} className="text-[10px]">{form.githubEnabled ? 'ENABLED' : 'DISABLED'}</Badge>
                  <Switch checked={form.githubEnabled} onCheckedChange={(v) => set('githubEnabled', v)} disabled={!isAdmin} aria-label="Enable GitHub" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>GitHub Enterprise URL</Label>
                <Input value={form.githubUrl} onChange={(e) => set('githubUrl', e.target.value)} disabled={!isAdmin} placeholder="https://github.example.com" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>OAuth client ID</Label>
                  <Input value={form.githubClientId} onChange={(e) => set('githubClientId', e.target.value)} disabled={!isAdmin} />
                </div>
                <div className="space-y-1.5">
                  <Label>OAuth client secret</Label>
                  <Input type="password" value={form.githubClientSecret} onChange={(e) => set('githubClientSecret', e.target.value)} disabled={!isAdmin} placeholder="••••••••" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Organization (for team lookup)</Label>
                <Input value={form.githubOrg} onChange={(e) => set('githubOrg', e.target.value)} disabled={!isAdmin} placeholder="acme-corp" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Team slugs → Admin</Label>
                  <Input value={form.githubAdminGroups} onChange={(e) => set('githubAdminGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-admins" />
                </div>
                <div className="space-y-1.5">
                  <Label>Team slugs → Operations</Label>
                  <Input value={form.githubOperationsGroups} onChange={(e) => set('githubOperationsGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-ops" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* GitLab self-hosted */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base flex items-center gap-2"><Gitlab className="h-4 w-4 text-primary" />GitLab (self-hosted)</CardTitle>
                  <CardDescription>On-prem GitLab OAuth + group → role mapping</CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={form.gitlabEnabled ? 'default' : 'secondary'} className="text-[10px]">{form.gitlabEnabled ? 'ENABLED' : 'DISABLED'}</Badge>
                  <Switch checked={form.gitlabEnabled} onCheckedChange={(v) => set('gitlabEnabled', v)} disabled={!isAdmin} aria-label="Enable GitLab" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>GitLab URL</Label>
                <Input value={form.gitlabUrl} onChange={(e) => set('gitlabUrl', e.target.value)} disabled={!isAdmin} placeholder="https://gitlab.example.com" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>OAuth application ID</Label>
                  <Input value={form.gitlabClientId} onChange={(e) => set('gitlabClientId', e.target.value)} disabled={!isAdmin} />
                </div>
                <div className="space-y-1.5">
                  <Label>OAuth secret</Label>
                  <Input type="password" value={form.gitlabClientSecret} onChange={(e) => set('gitlabClientSecret', e.target.value)} disabled={!isAdmin} placeholder="••••••••" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Group paths → Admin</Label>
                  <Input value={form.gitlabAdminGroups} onChange={(e) => set('gitlabAdminGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-admins" />
                </div>
                <div className="space-y-1.5">
                  <Label>Group paths → Operations</Label>
                  <Input value={form.gitlabOperationsGroups} onChange={(e) => set('gitlabOperationsGroups', e.target.value)} disabled={!isAdmin} placeholder="renovate-ops" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* AI Assistant (OpenAI-compatible) */}
      <AiAssistantCard form={form} isAdmin={isAdmin} set={set} dirty={!!dirty} saving={saving} save={save} />

      {/* Auth Config (from auth.config.yaml — read-only) */}
      <AuthConfigCard />

      {settings && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Current operator status</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-4 text-sm">
            <StatusPill label="Workspace" value={settings.bitbucketWorkspace} />
            <StatusPill label="Renovate image" value={settings.renovateImage} />
            <StatusPill label="Namespace" value={settings.targetNamespace} />
            <StatusPill label="Schedule" value={settings.renovateSchedule} />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function RoleRow({ color, title, desc }: { color: string; title: string; desc: string }) {
  const dot: Record<string, string> = {
    emerald: 'bg-emerald-500',
    amber: 'bg-amber-500',
    slate: 'bg-slate-500',
  }
  return (
    <div className="flex items-center gap-3">
      <span className={`h-2.5 w-2.5 rounded-full ${dot[color]}`} />
      <div>
        <div className="font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
    </div>
  )
}

function StatusPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}:</span>
      <Badge variant="secondary" className="font-mono text-xs">{value}</Badge>
    </div>
  )
}

interface AuthConfigValues {
  autoLoginReader: boolean
  autoLoginReaderUsername: string
  autoLoginReaderDisplayName: string
  visibleProviders: string[]
  providerOrder: string[]
  sourcePath: string
  loaded: boolean
}

function AuthConfigCard() {
  const [cfg, setCfg] = useState<AuthConfigValues | null>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/auth/config', { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setCfg(data.config)
      }
    } catch {
      /* non-admins get 403 — just don't show the card */
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  if (loading) return <Skeleton className="h-48 w-full" />
  if (!cfg) return null // user isn't admin

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2"><FileCog className="h-4 w-4 text-primary" />Auth configuration (YAML)</CardTitle>
            <CardDescription>Read-only view of auth.config.yaml — controls the login page</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-4 w-4" /> Reload
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!cfg.loaded && (
          <div className="rounded-md border border-amber-300/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            Config file not found at <code className="font-mono">{cfg.sourcePath}</code>. Using defaults.
          </div>
        )}
        <div className="rounded-lg border p-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Eye className="h-5 w-5 text-muted-foreground" />
            <div>
              <div className="text-sm font-medium">Auto-login as reader</div>
              <div className="text-xs text-muted-foreground">
                {cfg.autoLoginReader
                  ? `Visitors are automatically signed in as "${cfg.autoLoginReaderDisplayName}" (read-only)`
                  : 'Visitors see the login page'}
              </div>
            </div>
          </div>
          <Badge variant={cfg.autoLoginReader ? 'default' : 'secondary'} className="text-[10px]">
            {cfg.autoLoginReader ? 'ENABLED' : 'DISABLED'}
          </Badge>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5" /> Visible providers
            </div>
            <div className="flex flex-wrap gap-1.5">
              {cfg.visibleProviders.map((p) => (
                <Badge key={p} variant="outline" className="font-mono text-xs">{p}</Badge>
              ))}
              {cfg.visibleProviders.length === 0 && (
                <span className="text-xs text-muted-foreground">none (login page hidden)</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" /> Display order
            </div>
            <div className="flex flex-wrap gap-1.5">
              {cfg.providerOrder.map((p, i) => (
                <Badge key={p} variant="secondary" className="font-mono text-xs">
                  <span className="opacity-50 mr-1">{i + 1}.</span>{p}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
          <div className="flex items-center justify-between">
            <span>Config file path</span>
            <code className="font-mono">{cfg.sourcePath}</code>
          </div>
          {cfg.autoLoginReader && (
            <div className="flex items-center justify-between">
              <span>Auto-reader username</span>
              <code className="font-mono">{cfg.autoLoginReaderUsername}</code>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Edit <code className="font-mono">auth.config.yaml</code> on the server (or the mounted ConfigMap in OpenShift) to change these values. Changes take effect on the next request — no restart needed.
        </p>
      </CardContent>
    </Card>
  )
}

interface AiAssistantCardProps {
  form: SettingsT | null
  isAdmin: boolean
  set: <K extends keyof SettingsT>(key: K, value: SettingsT[K]) => void
  dirty: boolean
  saving: boolean
  save: () => Promise<void>
}

function AiAssistantCard({ form, isAdmin, set, dirty, saving, save }: AiAssistantCardProps) {
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; model?: string } | null>(null)

  if (!form) return null

  async function handleTest() {
    // Save first if there are unsaved changes so the test uses the latest config
    if (dirty) {
      try { await save() } catch { /* toast already shown */ }
    }
    setTesting(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/admin/ai/test', { method: 'POST' })
      const data = await res.json()
      setTestResult({ ok: !!data.ok, message: data.message || '', model: data.model })
    } catch (e: any) {
      setTestResult({ ok: false, message: e?.message || 'Request failed' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" />AI Assistant</CardTitle>
            <CardDescription>OpenAI-compatible endpoint for the &ldquo;Explain&rdquo; log button</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={form.aiEnabled ? 'default' : 'secondary'} className="text-[10px]">{form.aiEnabled ? 'ENABLED' : 'DISABLED'}</Badge>
            <Switch checked={form.aiEnabled} onCheckedChange={(v) => set('aiEnabled', v)} disabled={!isAdmin} aria-label="Enable AI assistant" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label>Base URL (OpenAI-compatible)</Label>
          <Input value={form.aiBaseUrl} onChange={(e) => set('aiBaseUrl', e.target.value)} disabled={!isAdmin} placeholder="http://ollama.example.com:11434/v1" />
          <p className="text-xs text-muted-foreground">
            Must include the <code>/v1</code> suffix. Works with Ollama, vLLM, LM Studio, LocalAI, OpenAI, Together, etc.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Model</Label>
            <Input value={form.aiModel} onChange={(e) => set('aiModel', e.target.value)} disabled={!isAdmin} placeholder="llama3.1" />
          </div>
          <div className="space-y-1.5">
            <Label>API key (optional)</Label>
            <Input type="password" value={form.aiApiKey} onChange={(e) => set('aiApiKey', e.target.value)} disabled={!isAdmin} placeholder="••••••••" />
            <p className="text-xs text-muted-foreground">Bearer token. Many local servers accept any value.</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleTest} disabled={testing || !isAdmin || !form.aiEnabled || !form.aiBaseUrl || !form.aiModel}>
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
            Test connection
          </Button>
          {dirty && form.aiEnabled && (
            <span className="text-xs text-amber-600">Save changes before testing</span>
          )}
        </div>

        {testResult && (
          <div className={cn(
            'rounded-md border p-3 text-sm flex items-start gap-2',
            testResult.ok
              ? 'border-emerald-300/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : 'border-red-300/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200',
          )}>
            {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 shrink-0 mt-0.5" />}
            <div className="min-w-0">
              <div className="font-medium">{testResult.ok ? 'Connection successful' : 'Connection failed'}</div>
              <div className="text-xs mt-0.5 break-words">{testResult.message}</div>
              {testResult.model && <div className="text-xs mt-0.5 opacity-75">Model: {testResult.model}</div>}
            </div>
          </div>
        )}

        <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
          <div className="font-medium text-foreground">Common local servers:</div>
          <div className="flex justify-between"><span>Ollama</span><code className="font-mono">http://localhost:11434/v1</code></div>
          <div className="flex justify-between"><span>vLLM</span><code className="font-mono">http://localhost:8000/v1</code></div>
          <div className="flex justify-between"><span>LM Studio</span><code className="font-mono">http://localhost:1234/v1</code></div>
          <div className="flex justify-between"><span>LocalAI</span><code className="font-mono">http://localhost:8080/v1</code></div>
          <div className="flex justify-between"><span>OpenAI</span><code className="font-mono">https://api.openai.com/v1</code></div>
          <div className="pt-1 border-t mt-1">
            When disabled, the &ldquo;Explain&rdquo; button falls back to the bundled z-ai-web-dev-sdk.
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
