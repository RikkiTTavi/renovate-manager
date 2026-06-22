import { getCurrentUser } from '@/lib/auth'
import { getAuthConfig } from '@/lib/auth-config'
import Login from '@/components/login'
import { AppShell } from '@/components/app-shell'
import { AutoReaderBootstrap } from '@/components/auto-reader-bootstrap'

export const dynamic = 'force-dynamic'

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ login?: string }>
}) {
  const params = await searchParams
  const forceLogin = params.login === '1'
  const user = await getCurrentUser()

  // If already signed in, show the app (unless the user explicitly wants to
  // re-authenticate — handled by the app shell's "sign in with real account").
  if (user) return <AppShell user={user} />

  // Auto-reader mode: transparently sign in read-only visitors, unless they
  // explicitly requested the real login page via ?login=1.
  const cfg = getAuthConfig()
  if (cfg.autoLoginReader && !forceLogin) {
    return <AutoReaderBootstrap displayName={cfg.autoLoginReaderDisplayName} />
  }

  return <Login />
}
