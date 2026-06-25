/**
 * OpenAI-compatible chat completions client.
 *
 * Talks to ANY server that implements the OpenAI `/v1/chat/completions` API:
 *   - Ollama        (http://localhost:11434/v1)
 *   - vLLM          (http://localhost:8000/v1)
 *   - LM Studio     (http://localhost:1234/v1)
 *   - LocalAI       (http://localhost:8080/v1)
 *   - text-generation-inference
 *   - OpenAI itself (https://api.openai.com/v1)
 *   - Azure OpenAI, Together, Anyscale, etc.
 *
 * Uses raw `fetch` (no SDK dependency). Server-only — never import from client.
 *
 * Configuration comes from the DB Settings row (editable by admins in the UI):
 *   aiEnabled, aiBaseUrl, aiApiKey, aiModel
 *
 * If AI is not enabled, callers fall back to the bundled z-ai-web-dev-sdk.
 */
import { db } from './db'

export interface AiConfig {
  enabled: boolean
  baseUrl: string
  apiKey: string
  model: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatResult {
  content: string
  model: string
  /** Which backend produced this result: "openai-compatible" | "z-ai-sdk" */
  backend: string
}

let cachedConfig: AiConfig | null = null
let cacheTime = 0
const CACHE_TTL = 5000 // 5s — settings are cheap to re-read but we batch

/** Load the AI config from DB Settings (with a short cache). */
export async function getAiConfig(): Promise<AiConfig> {
  const now = Date.now()
  if (cachedConfig && now - cacheTime < CACHE_TTL) return cachedConfig
  const s = await db.settings.findUnique({ where: { id: 'singleton' } })
  cachedConfig = {
    enabled: s?.aiEnabled ?? false,
    baseUrl: s?.aiBaseUrl || '',
    apiKey: s?.aiApiKey || '',
    model: s?.aiModel || '',
  }
  cacheTime = now
  return cachedConfig
}

/** Invalidate the config cache (call after settings update). */
export function invalidateAiConfigCache(): void {
  cachedConfig = null
  cacheTime = 0
}

/**
 * Send a chat completion request. If the DB has AI enabled (aiEnabled + baseUrl
 * + model), uses the OpenAI-compatible endpoint. Otherwise falls back to the
 * bundled z-ai-web-dev-sdk.
 */
export async function chat(messages: ChatMessage[]): Promise<ChatResult> {
  const cfg = await getAiConfig()
  if (cfg.enabled && cfg.baseUrl && cfg.model) {
    return chatOpenAiCompatible(cfg, messages)
  }
  return chatZaiSdk(messages)
}

/** Call an OpenAI-compatible /v1/chat/completions endpoint. */
async function chatOpenAiCompatible(cfg: AiConfig, messages: ChatMessage[]): Promise<ChatResult> {
  const url = joinUrl(cfg.baseUrl, 'chat/completions')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 90000) // 90s for slow local models

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cfg.apiKey) {
      headers['Authorization'] = `Bearer ${cfg.apiKey}`
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.2,
        stream: false,
      }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText)
      throw new Error(`OpenAI-compatible server returned ${res.status}: ${text.slice(0, 500)}`)
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
      error?: { message?: string }
    }
    if (data.error) {
      throw new Error(data.error.message || 'Unknown error from AI server')
    }
    const content = data.choices?.[0]?.message?.content
    if (!content) {
      throw new Error('AI server returned no content in choices[0].message.content')
    }
    return { content, model: cfg.model, backend: 'openai-compatible' }
  } finally {
    clearTimeout(timeout)
  }
}

/** Fall back to the bundled z-ai-web-dev-sdk. */
async function chatZaiSdk(messages: ChatMessage[]): Promise<ChatResult> {
  const ZAIModule = await import('z-ai-web-dev-sdk')
  const ZAI = ZAIModule.default
  const zai = await ZAI.create()
  const completion = await zai.chat.completions.create({
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    thinking: { type: 'disabled' },
  })
  const content = completion.choices[0]?.message?.content || ''
  return { content, model: 'z-ai-sdk', backend: 'z-ai-sdk' }
}

/**
 * Ping the configured OpenAI-compatible server with a minimal request to
 * verify connectivity + model availability. Used by the admin "Test" button.
 */
export async function testAiConnection(): Promise<{ ok: boolean; message: string; model?: string; backend?: string }> {
  const cfg = await getAiConfig()
  if (!cfg.enabled) {
    return { ok: false, message: 'AI assistant is disabled in Settings.' }
  }
  if (!cfg.baseUrl || !cfg.model) {
    return { ok: false, message: 'AI Base URL and Model are required.' }
  }
  try {
    const result = await chatOpenAiCompatible(cfg, [
      { role: 'user', content: 'Reply with the single word: OK' },
    ])
    return {
      ok: true,
      message: `Connected successfully. Server responded: "${result.content.trim().slice(0, 80)}".`,
      model: result.model,
      backend: result.backend,
    }
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Connection failed' }
  }
}

/** Join a base URL and a path, handling trailing/leading slashes. */
function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, '')
  const p = path.replace(/^\/+/, '')
  return `${b}/${p}`
}
