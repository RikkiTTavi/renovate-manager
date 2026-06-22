'use client'

import { useEffect, useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'

/**
 * Shown briefly while we POST to /api/auth/auto-reader to transparently create
 * a read-only session, then reload the page so the server component sees the
 * new session and renders the app shell.
 *
 * If the auto-reader endpoint is disabled (admin toggled it off), we fall back
 * to the normal login page.
 */
export function AutoReaderBootstrap({ displayName }: { displayName: string }) {
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/auth/auto-reader', { method: 'POST' })
      .then(async (r) => {
        if (!active) return
        if (!r.ok) {
          const body = await r.json().catch(() => ({}))
          throw new Error(body.error || `HTTP ${r.status}`)
        }
        // Session cookie is now set; reload to render the app shell
        window.location.assign('/')
      })
      .catch((e) => {
        if (!active) return
        setError(e.message || 'Failed to start read-only session')
      })
    return () => {
      active = false
    }
  }, [])

  if (error) {
    // Fall back to login page by navigating to /?login=1
    window.location.assign('/?login=1')
    return null
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-grid gap-4 p-6">
      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
        <ShieldCheck className="h-7 w-7" />
      </div>
      <div className="text-center">
        <div className="text-lg font-semibold">Signing you in as {displayName}…</div>
        <div className="text-sm text-muted-foreground mt-1">Read-only access · auto-login enabled</div>
      </div>
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  )
}
