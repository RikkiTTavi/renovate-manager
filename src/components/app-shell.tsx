'use client'

import { useState, useEffect } from 'react'
import {
  GitBranch, LayoutDashboard, FolderGit2, ListChecks, PlayCircle,
  ShieldCheck, Settings as SettingsIcon, LogOut, LogIn, Menu, Sun, Moon,
  Activity, ChevronRight, ScrollText, Gauge,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { useTheme } from 'next-themes'
import { ROLE_RANK, type Role } from '@/lib/rbac'
import type { SessionUser } from '@/lib/client'
import { api, ApiError } from '@/lib/client'
import { RoleBadge, initials } from '@/components/shared'
import { toast } from 'sonner'
import { DashboardSection } from '@/components/sections/dashboard'
import { RepositoriesSection } from '@/components/sections/repositories'
import { OnboardingListsSection } from '@/components/sections/onboarding-lists'
import { JobsSection } from '@/components/sections/jobs'
import { LogsSection } from '@/components/sections/logs'
import { ObservabilitySection } from '@/components/sections/observability'
import { AdminSection } from '@/components/sections/admin'
import { SettingsSection } from '@/components/sections/settings'

export type Section = 'dashboard' | 'repositories' | 'onboarding' | 'jobs' | 'logs' | 'observability' | 'admin' | 'settings'

const NAV: Array<{
  id: Section
  label: string
  icon: React.ComponentType<{ className?: string }>
  minRole: Role
  description: string
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, minRole: 'READONLY', description: 'Overview & stats' },
  { id: 'repositories', label: 'Repositories', icon: FolderGit2, minRole: 'READONLY', description: 'Autodiscover filter' },
  { id: 'onboarding', label: 'Onboarding Lists', icon: ListChecks, minRole: 'READONLY', description: 'PR configurations' },
  { id: 'jobs', label: 'Jobs', icon: PlayCircle, minRole: 'READONLY', description: 'Renovate runs' },
  { id: 'logs', label: 'Logs', icon: ScrollText, minRole: 'READONLY', description: 'Log explorer' },
  { id: 'observability', label: 'Observability', icon: Gauge, minRole: 'READONLY', description: 'Prometheus metrics' },
  { id: 'admin', label: 'Admin', icon: ShieldCheck, minRole: 'ADMIN', description: 'Users & audit log' },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, minRole: 'READONLY', description: 'Operator config' },
]

export function AppShell({ user }: { user: SessionUser }) {
  const [section, setSection] = useState<Section>('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [operatorOnline, setOperatorOnline] = useState<boolean | null>(null)
  const { theme, setTheme } = useTheme()

  // Probe operator health on mount and periodically
  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch('/api/healthz', { cache: 'no-store' })
        const data = await res.json()
        if (active) setOperatorOnline(data?.operator?.status === 'ok')
      } catch {
        if (active) setOperatorOnline(false)
      }
    }
    run()
    const t = setInterval(run, 30000)
    return () => { active = false; clearInterval(t) }
  }, [])

  const canSee = (min: Role) => ROLE_RANK[user.role] >= ROLE_RANK[min]
  const visibleNav = NAV.filter((n) => canSee(n.minRole))

  // Compute effective section: if current section not allowed for role, fall back
  const effectiveSection: Section = canSee(NAV.find((n) => n.id === section)?.minRole || 'READONLY')
    ? section
    : 'dashboard'

  async function handleLogout() {
    try {
      await api.logout()
    } catch {
      /* ignore */
    }
    window.location.href = '/'
  }

  /** Clear the auto-reader session and show the real login page. */
  async function handleElevate() {
    try {
      await api.logout()
    } catch {
      /* ignore */
    }
    window.location.href = '/?login=1'
  }

  const go = (s: Section) => {
    setSection(s)
    setMobileOpen(false)
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="flex flex-1 min-h-0">
        {/* Desktop sidebar */}
        <aside className="hidden md:flex w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border">
          <SidebarContent
            user={user}
            section={effectiveSection}
            onNavigate={go}
            operatorOnline={operatorOnline}
            visibleNav={visibleNav}
          />
        </aside>

        {/* Mobile sidebar (sheet) */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 p-0 bg-sidebar text-sidebar-foreground border-sidebar-border">
            <SheetHeader className="sr-only">
              <SheetTitle>Navigation</SheetTitle>
            </SheetHeader>
            <SidebarContent
              user={user}
              section={effectiveSection}
              onNavigate={go}
              operatorOnline={operatorOnline}
              visibleNav={visibleNav}
            />
          </SheetContent>
        </Sheet>

        {/* Main column */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* Top bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card/80 backdrop-blur px-4">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-medium text-muted-foreground hidden sm:inline">Renovate Operator</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground hidden sm:inline" />
              <h1 className="text-sm font-semibold truncate capitalize">
                {NAV.find((n) => n.id === effectiveSection)?.label}
              </h1>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <OperatorPill online={operatorOnline} />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Toggle theme"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
              <div className="flex items-center gap-2 pl-2 border-l">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
                    {initials(user.displayName || user.username)}
                  </AvatarFallback>
                </Avatar>
                <div className="hidden sm:flex flex-col leading-tight">
                  <span className="text-xs font-medium">{user.displayName}</span>
                  <span className="text-[11px] text-muted-foreground">@{user.username}</span>
                </div>
                <RoleBadge role={user.role} className="hidden sm:inline-flex" />
                {user.provider === 'auto-reader' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5"
                    onClick={handleElevate}
                    title="Clear the auto-reader session and sign in with a real account"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Sign in</span>
                  </Button>
                )}
                <Button variant="ghost" size="icon" aria-label="Sign out" onClick={handleLogout}>
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </header>

          {/* Section content */}
          <main className="flex-1 min-h-0 overflow-y-auto scroll-thin">
            <div className="mx-auto max-w-7xl p-4 sm:p-6">
              {effectiveSection === 'dashboard' && <DashboardSection user={user} onNavigate={go} />}
              {effectiveSection === 'repositories' && <RepositoriesSection user={user} />}
              {effectiveSection === 'onboarding' && <OnboardingListsSection user={user} />}
              {effectiveSection === 'jobs' && <JobsSection user={user} />}
              {effectiveSection === 'logs' && <LogsSection user={user} onNavigate={go} />}
              {effectiveSection === 'observability' && <ObservabilitySection user={user} />}
              {effectiveSection === 'admin' && user.role === 'ADMIN' && <AdminSection />}
              {effectiveSection === 'settings' && <SettingsSection user={user} />}
            </div>
          </main>
        </div>
      </div>

      {/* Sticky footer */}
      <footer className="border-t bg-card py-3 px-4 text-center text-xs text-muted-foreground">
        Renovate Operator for OpenShift · Python + Next.js · Bitbucket auth & RBAC
      </footer>
    </div>
  )
}

function SidebarContent({
  user, section, onNavigate, operatorOnline, visibleNav,
}: {
  user: SessionUser
  section: Section
  onNavigate: (s: Section) => void
  operatorOnline: boolean | null
  visibleNav: typeof NAV
}) {
  return (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="flex items-center gap-3 px-4 h-14 border-b border-sidebar-border">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
          <GitBranch className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Renovate Operator</div>
          <div className="text-[11px] text-sidebar-foreground/60">OpenShift</div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1 scroll-thin">
        {visibleNav.map((item) => {
          const active = section === item.id
          const Icon = item.icon
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={cn(
                'w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors text-left',
                active
                  ? 'bg-sidebar-primary text-sidebar-primary-foreground shadow-sm'
                  : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="flex-1 font-medium">{item.label}</span>
              {item.id === 'admin' && <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 bg-sidebar-accent-foreground/10 text-sidebar-accent-foreground">ADMIN</Badge>}
            </button>
          )
        })}
      </nav>

      {/* User block */}
      <div className="border-t border-sidebar-border p-3 space-y-2">
        <div className="flex items-center gap-2 rounded-lg bg-sidebar-accent/60 px-3 py-2">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-sidebar-primary/20 text-sidebar-accent-foreground text-xs font-semibold">
              {initials(user.displayName || user.username)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium truncate">{user.displayName}</div>
            <div className="text-[11px] text-sidebar-foreground/60 truncate">@{user.username}</div>
          </div>
        </div>
        <div className="flex items-center justify-between px-1">
          <RoleBadge role={user.role} />
          <span className="text-[11px] text-sidebar-foreground/60 flex items-center gap-1">
            <Activity className="h-3 w-3" />
            {operatorOnline === null ? '…' : operatorOnline ? 'Operator online' : 'Operator offline'}
          </span>
        </div>
      </div>
    </div>
  )
}

function OperatorPill({ online }: { online: boolean | null }) {
  return (
    <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium">
      <span className={cn('h-1.5 w-1.5 rounded-full', online === null ? 'bg-muted-foreground' : online ? 'bg-emerald-500' : 'bg-red-500')} />
      <span className="text-muted-foreground">{online === null ? 'Checking…' : online ? 'Operator online' : 'Operator offline'}</span>
    </span>
  )
}
