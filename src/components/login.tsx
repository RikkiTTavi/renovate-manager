'use client'

import { useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { GitBranch, ShieldCheck, Wrench, Eye, ArrowRight, Loader2, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { api, ApiError, type SessionUser } from '@/lib/client'
import type { Role } from '@/lib/rbac'
import { ROLE_LABEL } from '@/components/shared'
import { toast } from 'sonner'

function LoginInner() {
  const router = useRouter()
  const params = useSearchParams()
  const oauthStatus = params.get('oauth')
  const [busy, setBusy] = useState<Role | 'user' | null>(null)
  const [customUser, setCustomUser] = useState('')
  const [customGroups, setCustomGroups] = useState('')
  const [showCustom, setShowCustom] = useState(false)

  const oauthMessage =
    oauthStatus === 'unconfigured'
      ? 'Bitbucket OAuth is not configured — using demo sign-in. In production, set BITBUCKET_OAUTH_CLIENT_ID/SECRET.'
      : oauthStatus === 'error'
        ? `Bitbucket sign-in failed (${params.get('msg') || 'unknown'}). Try a demo login.`
        : null

  async function handleDemo(role: Role) {
    setBusy(role)
    try {
      await api.demoLogin(role)
      router.refresh()
      // force a full reload so server components re-evaluate session
      window.location.href = '/'
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Sign-in failed')
      setBusy(null)
    }
  }

  async function handleBitbucket(role: Role) {
    setBusy(role)
    // hits /api/auth/bitbucket/login?demo=ROLE → redirect to callback → sets session → redirect /
    window.location.href = `/api/auth/bitbucket/login?demo=${role}`
  }

  async function handleCustomUser(e: React.FormEvent) {
    e.preventDefault()
    if (!customUser.trim()) return
    setBusy('user')
    try {
      const groups = customGroups
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean)
      await api.userLogin(customUser.trim(), groups)
      window.location.href = '/'
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Sign-in failed')
      setBusy(null)
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-grid">
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-5xl grid lg:grid-cols-2 gap-8 items-center">
          {/* Left: hero */}
          <div className="hidden lg:flex flex-col gap-6 pr-6">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
                <GitBranch className="h-6 w-6" />
              </div>
              <div>
                <div className="text-xl font-semibold tracking-tight">Renovate Operator</div>
                <div className="text-sm text-muted-foreground">for OpenShift</div>
              </div>
            </div>
            <h1 className="text-3xl font-bold tracking-tight leading-tight">
              Controlled dependency updates,<br />on your terms.
            </h1>
            <p className="text-muted-foreground leading-relaxed">
              A self-hosted Renovate operator that lets you curate exactly which repositories
              receive PRs via an autodiscover filter, assign each repo to a distinct onboarding
              list, and run jobs in your OpenShift cluster — all behind Bitbucket authentication
              and granular role-based access.
            </p>
            <div className="grid grid-cols-1 gap-3 mt-2">
              <Feature icon={<ShieldCheck className="h-4 w-4" />} title="Bitbucket auth + RBAC">
                Admin, Operations, and Read-only roles mapped from your Bitbucket groups.
              </Feature>
              <Feature icon={<Eye className="h-4 w-4" />} title="Autodiscover filter">
                Whitelist the repos Renovate touches — only listed repos get PRs.
              </Feature>
              <Feature icon={<GitBranch className="h-4 w-4" />} title="Multiple onboarding lists">
                Different onboarding PR configs per group of repositories.
              </Feature>
              <Feature icon={<Wrench className="h-4 w-4" />} title="OpenShift job runner">
                Python operator launches Renovate as Kubernetes Jobs in your namespace.
              </Feature>
            </div>
          </div>

          {/* Right: login card */}
          <Card className="shadow-xl border-border/60">
            <CardHeader>
              <div className="flex items-center gap-3 lg:hidden">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <GitBranch className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Renovate Operator</CardTitle>
                  <CardDescription>for OpenShift</CardDescription>
                </div>
              </div>
              <CardTitle className="hidden lg:block">Sign in</CardTitle>
              <CardDescription>
                Authenticate with Bitbucket to manage Renovate across your repositories.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {oauthMessage && (
                <div className="rounded-md border border-amber-300/60 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {oauthMessage}
                </div>
              )}

              <Button
                size="lg"
                className="w-full"
                onClick={() => handleBitbucket('ADMIN')}
                disabled={busy !== null}
              >
                {busy && busy !== 'user' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                Sign in with Bitbucket
              </Button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">Demo sign-in</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <DemoButton role="ADMIN" icon={<ShieldCheck className="h-4 w-4" />} busy={busy} onClick={handleDemo} />
                <DemoButton role="OPERATIONS" icon={<Wrench className="h-4 w-4" />} busy={busy} onClick={handleDemo} />
                <DemoButton role="READONLY" icon={<Eye className="h-4 w-4" />} busy={busy} onClick={handleDemo} />
              </div>

              <button
                type="button"
                onClick={() => setShowCustom((v) => !v)}
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4"
              >
                {showCustom ? 'Hide' : 'Sign in as a mapped Bitbucket user'}
              </button>

              {showCustom && (
                <form onSubmit={handleCustomUser} className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cu" className="text-xs">Bitbucket username</Label>
                    <Input id="cu" value={customUser} onChange={(e) => setCustomUser(e.target.value)} placeholder="e.g. alice" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cg" className="text-xs">Group slugs (comma-separated)</Label>
                    <Input id="cg" value={customGroups} onChange={(e) => setCustomGroups(e.target.value)} placeholder="renovate-admins, frontend-team" />
                    <p className="text-[11px] text-muted-foreground">
                      Members of the configured admin/operations groups get elevated roles automatically.
                    </p>
                  </div>
                  <Button type="submit" size="sm" disabled={busy !== null || !customUser.trim()} className="w-full">
                    {busy === 'user' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                    Sign in as user
                  </Button>
                </form>
              )}
            </CardContent>
            <CardFooter className="text-xs text-muted-foreground justify-between">
              <span>Python + Next.js · OpenShift</span>
              <span>v1.0</span>
            </CardFooter>
          </Card>
        </div>
      </main>
      <footer className="border-t bg-card/50 py-4 text-center text-xs text-muted-foreground">
        Renovate Operator · Self-hosted dependency automation for OpenShift
      </footer>
    </div>
  )
}

function Feature({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">{icon}</div>
      <div>
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

function DemoButton({
  role,
  icon,
  busy,
  onClick,
}: {
  role: Role
  icon: React.ReactNode
  busy: Role | 'user' | null
  onClick: (r: Role) => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="flex-col h-auto py-2.5 gap-1.5"
      onClick={() => onClick(role)}
      disabled={busy !== null}
    >
      {busy === role ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      <span className="text-[11px]">{ROLE_LABEL[role]}</span>
    </Button>
  )
}

export default function Login() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  )
}

export type { SessionUser }
