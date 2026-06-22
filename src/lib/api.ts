/**
 * Shared API helpers: JSON responses + audit logging.
 */
import { NextResponse } from 'next/server'
import { db } from './db'
import type { SessionUser } from './auth'

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status })
}

export function jsonError(message: string, status = 400, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status })
}

export async function audit(
  user: SessionUser | { id: string } | null,
  action: string,
  targetType: string,
  targetId?: string | null,
  targetLabel?: string | null,
  details?: Record<string, unknown>,
) {
  try {
    await db.auditLog.create({
      data: {
        userId: user?.id ?? null,
        action,
        targetType,
        targetId: targetId ?? null,
        targetLabel: targetLabel ?? null,
        details: JSON.stringify(details ?? {}),
      },
    })
  } catch (e) {
    // audit must never break the request
    console.error('audit log failed', e)
  }
}

/** Parse a possibly-JSON string field from DB into an object; fallback to {} or [] */
export function parseJsonField<T = unknown>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback
  try {
    return JSON.parse(s) as T
  } catch {
    return fallback
  }
}
