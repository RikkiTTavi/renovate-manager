'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  GitBranch, ShieldCheck, Wrench, Eye, ArrowRight, Loader2, KeyRound,
  Github, Gitlab, Building2, Fingerprint,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { api, ApiError, type SessionUser, type ProvidersResponse, type ProviderId } from '@/lib/client'
import type { Role } from '@/lib/rbac'
import { ROLE_LABEL } from '@/components/shared'
import { toast } from 'sonner'

function LoginInner() {
  const router = useRouter()
  const params = useSearchParams()
  const oauthStatus = params.get('oauth')
  const [busy, setBusy] = useState<string | null>(null)
  const [providersResp, setProvidersResp] = useState<ProvidersResponse | null>(null)
  const [customUser, setCustomUser] = useState('')
  const [customGroups, setCustomGroups] = useState('')
  const [showCustom, setShowCustom] = useState(false)

  useEffect(() => {
    api.providers()
      .then((r) => setProvidersResp(r))
      .catch(() => setProvidersResp(null))
  }, [])

  const oauthMessage =
    oauthStatus === 'unconfigured'
      ? 'Bitbucket OAuth is not configured — using demo sign-in. In production, set BITBUCKET_OAUTH_CLIENT_ID/SECRET.'
      : oauthStatus === 'error'
        ? `Bitbucket sign-in failed (${params.get('msg') || 'unknown'}). Try a demo login.`
        : oauthStatus === 'saml_unconfigured'
          ? 'SAML/SSO is not enabled. An admin must configure it in Settings.'
          : oauthStatus === 'saml_error'
            ? `SAML sign-in failed (${params.get('msg') || 'unknown'}). Check your IdP / SP metadata.`
            : oauthStatus === 'github_error'
              ? `GitHub sign-in failed (${params.get('msg') || 'unknown'}).`
              : oauthStatus === 'gitlab_error'
                ? `GitLab sign-in failed (${params.get('msg') || 'unknown'}).`
                : null

  async function handleDemo(role: Role) {
    setBusy(`demo-${role}`)
    try {
      await api.demoLogin(role)
      window.location.assign('/')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Sign-in failed')
      setBusy(null)
    }
  }

  function handleProvider(provider: 'bitbucket' | 'github' | 'gitlab' | 'saml') {
    setBusy(provider)
    const url =
      provider === 'bitbucket' ? '/api/auth/bitbucket/login?demo=ADMIN'
      : provider === 'github' ? '/api/auth/github/login?demo=ADMIN'
      : provider === 'gitlab' ? '/api/auth/gitlab/login?demo=ADMIN'
      : '/api/auth/saml/login'
    window.location.assign(url)
  }

  async function handleCustomUser(e: React.FormEvent) {
    e.preventDefault()
    if (!customUser.trim()) return
    setBusy('user')
    try {
      const groups = customGroups.split(',').map((g) => g.trim()).filter(Boolean)
      await api.userLogin(customUser.trim(), groups)
      window.location.assign('/')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Sign-in failed')
      setBusy(null)
    }
  }

  // Build the list of provider buttons from the server's `visible` array,
  // which is already ordered + filtered by auth.config.yaml (visibleProviders +
  // providerOrder) and the DB-enabled flags.
  const PROVIDER_ICONS: Record<ProviderId, React.ReactNode> = {
    bitbucket: <KeyRound className="h-4 w-4" />,
    github: <Github className="h-4 w-4" />,
    gitlab: <Gitlab className="h-4 w-4" />,
    saml: <Fingerprint className="h-4 w-4" />,
  }
  const providerButtons: Array<{
    id: ProviderId
    label: string
    icon: React.ReactNode
    sublabel?: string
    configured: boolean
    enabled: boolean
  }> = providersResp
    ? providersResp.visible.map((p) => ({
        id: p.id,
        label: p.label,
        icon: PROVIDER_ICONS[p.id],
        sublabel:
          p.id === 'bitbucket'
            ? p.configured ? undefined : 'demo mode'
            : p.id === 'saml'
              ? 'Active Directory'
              : p.url || undefined,
        configured: p.configured,
        enabled: p.enabled,
      }))
    : [{ id: 'bitbucket', label: 'Bitbucket', icon: PROVIDER_ICONS.bitbucket, configured: false, enabled: true }]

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
              list, and run jobs in your OpenShift cluster — behind SSO/SAML, Bitbucket, GitHub,
              or GitLab authentication with role-based access.
            </p>
            <div className="grid grid-cols-1 gap-3 mt-2">
              <Feature icon={<Fingerprint className="h-4 w-4" />} title="SSO/SAML + multi-provider auth">
                SAML SSO with AD group → role mapping. Plus Bitbucket, GitHub Enterprise &amp; GitLab self-hosted.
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
                Authenticate with your configured identity provider to manage Renovate.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {oauthMessage && (
                <div className="rounded-md border border-amber-300/60 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {oauthMessage}
                </div>
              )}

              {/* Provider buttons — ordered + filtered by auth.config.yaml */}
              <div className="space-y-2">
                {providerButtons.map((p) => {
                  const disabled = busy !== null || !p.enabled
                  return (
                    <Button
                      key={p.id}
                      size="lg"
                      variant={p.id === 'bitbucket' ? 'default' : 'outline'}
                      className="w-full justify-start gap-3"
                      onClick={() => handleProvider(p.id)}
                      disabled={disabled}
                      title={!p.enabled ? 'This provider is disabled in Settings' : undefined}
                    >
                      {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : p.icon}
                      <span className="flex-1 text-left">
                        Sign in with {p.label}
                        {p.sublabel && <span className="block text-[10px] font-normal opacity-70">{p.sublabel}</span>}
                      </span>
                      {!p.configured && p.id !== 'bitbucket' && p.enabled && (
                        <Badge variant="secondary" className="text-[9px]">not configured</Badge>
                      )}
                      {!p.enabled && (
                        <Badge variant="secondary" className="text-[9px]">disabled</Badge>
                      )}
                    </Button>
                  )
                })}
                {providerButtons.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-2">
                    No login providers are visible. Check <code>auth.config.yaml</code>.
                  </p>
                )}
              </div>

              <div className="relative pt-1">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">Demo sign-in</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <DemoButton role="ADMIN" icon={<ShieldCheck className="h-4 w-4" />} busy={busy?.startsWith('demo-') ? busy as Role : null} onClick={handleDemo} />
                <DemoButton role="OPERATIONS" icon={<Wrench className="h-4 w-4" />} busy={busy?.startsWith('demo-') ? busy as Role : null} onClick={handleDemo} />
                <DemoButton role="READONLY" icon={<Eye className="h-4 w-4" />} busy={busy?.startsWith('demo-') ? busy as Role : null} onClick={handleDemo} />
              </div>

              <button
                type="button"
                onClick={() => setShowCustom((v) => !v)}
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4"
              >
                {showCustom ? 'Hide' : 'Sign in as a mapped user'}
              </button>

              {showCustom && (
                <form onSubmit={handleCustomUser} className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cu" className="text-xs">Username</Label>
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

              {providersResp?.providers.saml.enabled && providersResp.providers.saml.configured && providersResp.visible.some((p) => p.id === 'saml') && (
                <div className="rounded-md border bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5 inline mr-1.5" />
                  SAML SP metadata for your IdP: <a href="/api/auth/saml/metadata" target="_blank" rel="noreferrer" className="text-primary hover:underline font-mono">/api/auth/saml/metadata</a>
                </div>
              )}
            </CardContent>
            <CardFooter className="text-xs text-muted-foreground justify-between">
              <span>Python + Next.js · OpenShift</span>
              <span>v1.1</span>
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
  busy: Role | null
  onClick: (r: Role) => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="flex-col h-auto py-2.5 gap-1.5"
      onClick={() => onClick(role)}
      disabled={busy !== null && busy !== role}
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
