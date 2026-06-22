/**
 * GET /api/healthz   liveness for probes; also checks operator reachability.
 */
import { json } from '@/lib/api'
import { operatorHealth } from '@/lib/operator'

export const dynamic = 'force-dynamic'

export async function GET() {
  let operator = null
  try {
    operator = await operatorHealth()
  } catch {
    operator = { status: 'unreachable' }
  }
  return json({ status: 'ok', operator })
}
