import { getCurrentUser } from '@/lib/auth'
import Login from '@/components/login'
import { AppShell } from '@/components/app-shell'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const user = await getCurrentUser()
  if (!user) return <Login />
  return <AppShell user={user} />
}
