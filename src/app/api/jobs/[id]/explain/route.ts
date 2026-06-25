/**
 * POST /api/jobs/[id]/explain  (OPERATIONS+)
 *
 * Sends the job's logs to the AI and returns a plain-Markdown explanation of
 * what happened in the run.
 *
 * The AI backend is configurable in Settings:
 *   - If "AI Assistant" is enabled → uses the OpenAI-compatible endpoint
 *     (Ollama, vLLM, LM Studio, LocalAI, OpenAI, etc.)
 *   - Otherwise → falls back to the bundled z-ai-web-dev-sdk
 *
 * Body (optional):
 *   { "question": "Why did this job fail?" }   — free-form follow-up question
 *                                                (defaults to a general explain)
 *
 * Response: { explanation: "<markdown>", backend: "<openai-compatible|z-ai-sdk>", model: "<name>" }
 */
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { json, jsonError } from '@/lib/api'
import { getOperatorJob } from '@/lib/operator'
import { chat } from '@/lib/ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

const SYSTEM_PROMPT = `You are a senior DevOps engineer who specializes in Renovate CE (Mend Renovate Community Edition) and dependency automation on OpenShift.

You are given the raw text logs from a single Renovate job run. Your job is to explain what happened in plain language so an operator can quickly understand:

1. What the run did (repository, platform, branches/PRs created, packages updated).
2. Whether it succeeded or failed, and WHY if it failed.
3. Any warnings or notable events (e.g. lockfile maintenance, grouped updates, rate limits).
4. A short actionable recommendation if something looks wrong (e.g. "check the RENOVATE_TOKEN scope", "the onboarding config is missing npm manager").

Format your answer as concise Markdown with these sections:
- **Summary** (1-2 sentences)
- **What happened** (bullet list of key events)
- **Outcome** (success/failure + key numbers: PRs created, packages updated, duration)
- **Recommendations** (only if relevant; omit if everything looks fine)

Keep it under ~250 words. Use the log timestamps and levels (INFO/DEBUG/WARN/ERROR) to ground your explanation. If the logs are empty or the job is still running, say so. Do NOT fabricate details that aren't in the logs.`

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return jsonError('Not authenticated', 401)

  const { id } = await ctx.params
  const job = await db.job.findUnique({
    where: { id },
    include: { repository: { select: { fullName: true } } },
  })
  if (!job) return jsonError('Job not found', 404)

  // Gather the latest logs. For live jobs, sync from the operator first.
  let logs = job.logs || ''
  if (job.status === 'PENDING' || job.status === 'RUNNING') {
    try {
      const op = await getOperatorJob(job.id)
      if (op.logs) {
        logs = op.logs
        await db.job.update({ where: { id }, data: { logs } })
      }
    } catch {
      // operator unreachable — use stored logs
    }
  }

  if (!logs.trim()) {
    return json({ explanation: '_No logs available for this job yet._', backend: 'none', model: 'none' })
  }

  // Optional free-form question from the user
  let question = ''
  try {
    const body = await req.json()
    question = typeof body?.question === 'string' ? body.question.trim() : ''
  } catch {
    /* body optional */
  }

  // Cap the log size sent to the model to avoid token blow-ups.
  const maxLogChars = 12000
  const trimmedLogs = logs.length > maxLogChars
    ? `…(truncated; showing last ${maxLogChars} chars)\n` + logs.slice(-maxLogChars)
    : logs

  const userContent = question
    ? `Job: ${job.repository?.fullName || 'unknown'} (status: ${job.status})\n\nLog output:\n\`\`\`\n${trimmedLogs}\n\`\`\`\n\nQuestion: ${question}`
    : `Job: ${job.repository?.fullName || 'unknown'} (status: ${job.status})\n\nLog output:\n\`\`\`\n${trimmedLogs}\n\`\`\`\n\nExplain what happened in this Renovate run.`

  try {
    const result = await chat([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ])
    return json({
      explanation: result.content || '_The AI returned an empty explanation. Try again._',
      backend: result.backend,
      model: result.model,
    })
  } catch (e: any) {
    console.error('AI explain failed', e)
    return jsonError(
      `AI explanation failed: ${e?.message || 'unknown error'}. ` +
      `Configure an OpenAI-compatible endpoint in Settings → AI Assistant, ` +
      `or ensure the default z-ai-web-dev-sdk is available.`,
      502,
    )
  }
}

