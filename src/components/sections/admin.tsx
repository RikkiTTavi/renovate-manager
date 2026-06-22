'use client'

import { useEffect, useState, useMemo } from 'react'
import {
  ShieldCheck, Users, History, RefreshCw, Loader2, UserCog, Power,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { api, ApiError, type SessionUser, type AuditLog, type Role } from '@/lib/client'
import { RoleBadge, ROLE_LABEL, relativeTime, formatDateTime, initials } from '@/components/shared'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

type AdminUser = SessionUser & { active: boolean; lastLoginAt: string | null; createdAt: string }

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Sign in',
  'auth.logout': 'Sign out',
  'repo.add': 'Add repository',
  'repo.update': 'Update repository',
  'repo.remove': 'Remove repository',
  'job.trigger': 'Trigger job',
  'job.trigger.failed': 'Job trigger failed',
  'job.cancel': 'Cancel job',
  'onboarding.create': 'Create onboarding list',
  'onboarding.update': 'Update onboarding list',
  'onboarding.delete': 'Delete onboarding list',
  'user.role.update': 'Update user role',
  'settings.update': 'Update settings',
}

export function AdminSection() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-primary" />
          Administration
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          Manage user roles and review the audit trail of all actions.
        </p>
      </div>

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users"><Users className="h-4 w-4 mr-2 inline" />Users</TabsTrigger>
          <TabsTrigger value="audit"><History className="h-4 w-4 mr-2 inline" />Audit log</TabsTrigger>
        </TabsList>
        <TabsContent value="users"><UsersTab /></TabsContent>
        <TabsContent value="audit"><AuditTab /></TabsContent>
      </Tabs>
    </div>
  )
}

function UsersTab() {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const r = await api.users()
      setUsers(r.users as AdminUser[])
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function changeRole(u: AdminUser, role: Role) {
    try {
      const res = await api.updateUser(u.id, { role })
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: res.user.role } : x)))
      toast.success(`${u.username} is now ${ROLE_LABEL[role]}`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Update failed')
    }
  }

  async function toggleActive(u: AdminUser, active: boolean) {
    try {
      await api.updateUser(u.id, { active })
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, active } : x)))
      toast.success(`${u.username} ${active ? 'activated' : 'deactivated'}`)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Update failed')
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">Users</CardTitle>
          <CardDescription>Authenticated users and their assigned roles</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Groups</TableHead>
                  <TableHead className="w-[180px]">Role</TableHead>
                  <TableHead className="w-[100px]">Active</TableHead>
                  <TableHead className="w-[130px]">Last login</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Avatar className="h-8 w-8">
                          <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
                            {initials(u.displayName || u.username)}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="text-sm font-medium">{u.displayName}</div>
                          <div className="text-xs text-muted-foreground">@{u.username}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">{u.provider}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {u.groups.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          u.groups.map((g) => (
                            <Badge key={g} variant="secondary" className="text-[10px] font-mono">{g}</Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Select value={u.role} onValueChange={(v) => changeRole(u, v as Role)}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ADMIN">Admin</SelectItem>
                          <SelectItem value="OPERATIONS">Operations</SelectItem>
                          <SelectItem value="READONLY">Read-only</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Switch checked={u.active} onCheckedChange={(v) => toggleActive(u, v)} aria-label="Toggle active" />
                    </TableCell>
                    <TableCell>
                      <span className="text-xs text-muted-foreground">{relativeTime(u.lastLoginAt)}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function AuditTab() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [actionFilter, setActionFilter] = useState<string>('all')

  const load = async () => {
    setLoading(true)
    try {
      const r = await api.audit({ limit: 200 })
      setLogs(r.logs)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to load audit log')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const actions = useMemo(() => Array.from(new Set(logs.map((l) => l.action))).sort(), [logs])
  const filtered = actionFilter === 'all' ? logs : logs.filter((l) => l.action === actionFilter)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">Audit log</CardTitle>
          <CardDescription>Chronological record of all mutating actions</CardDescription>
        </div>
        <div className="flex gap-2">
          <Select value={actionFilter} onValueChange={setActionFilter}>
            <SelectTrigger className="w-[200px] h-8 text-xs"><SelectValue placeholder="All actions" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All actions</SelectItem>
              {actions.map((a) => <SelectItem key={a} value={a}>{ACTION_LABELS[a] || a}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">No audit entries.</div>
        ) : (
          <div className="max-h-[600px] overflow-y-auto scroll-thin divide-y">
            {filtered.map((l) => (
              <div key={l.id} className="flex items-start gap-3 p-3 hover:bg-muted/30">
                <div className="mt-0.5">
                  <ActionIcon action={l.action} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{ACTION_LABELS[l.action] || l.action}</span>
                    {l.targetLabel && <Badge variant="outline" className="text-[10px] font-mono">{l.targetLabel}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {l.user ? `${l.user.displayName} (@${l.user.username})` : 'system'} · {l.targetType}
                    {Object.keys(l.details).length > 0 && (
                      <span className="ml-1 font-mono">{JSON.stringify(l.details)}</span>
                    )}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground shrink-0" title={formatDateTime(l.createdAt)}>
                  {relativeTime(l.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ActionIcon({ action }: { action: string }) {
  const cls = 'h-4 w-4'
  if (action.startsWith('auth')) return <UserCog className={cn(cls, 'text-sky-500')} />
  if (action.startsWith('repo')) return <Power className={cn(cls, 'text-emerald-500')} />
  if (action.startsWith('job')) return <History className={cn(cls, 'text-violet-500')} />
  if (action.startsWith('onboarding')) return <ShieldCheck className={cn(cls, 'text-amber-500')} />
  return <History className={cn(cls, 'text-muted-foreground')} />
}
