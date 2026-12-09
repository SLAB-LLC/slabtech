import { createClient as createAnonClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { createServiceRoleClient } from '@/utils/supabase/service-role'

/**
 * Solo plans (sql/solo-plans-migration.sql). Solo reps live in SLAB's house company and are
 * Free unless they have a live Pro subscription; reps on a real company are always Pro.
 */
export const SOLO_COMPANY_SLUG = 'slab-internal'
export const PRO_TRIAL_DAYS = 7
export const LIVE_STATUSES = ['trialing', 'active', 'past_due']

export function siteOrigin(request: NextRequest): string {
  return process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin
}

/** The app's signed-in rep, from the Supabase access token it sends as a bearer token */
export async function userFromBearer(request: NextRequest): Promise<{ id: string; email: string } | null> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const anon = createAnonClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user } } = await anon.auth.getUser(token)
  return user?.email ? { id: user.id, email: user.email } : null
}

export async function isPro(userId: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient().rpc('user_is_pro', { p_user: userId })
  if (error) {
    console.error('user_is_pro failed', error)
    return false
  }
  return data === true
}

// --- Email confirmation links for new solo accounts ---------------------------------------
// The token is the user id + the time it was made, signed with a server secret. It proves the
// person opened the email we sent to that address. Links last 3 days.
const CONFIRM_MAX_AGE_MS = 3 * 86400000

function secret(): string {
  const s = process.env.SIGN_IN_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('No secret for confirmation links')
  return s
}

const sign = (payload: string) => createHmac('sha256', secret()).update(`solo-confirm:${payload}`).digest('base64url')

export function makeConfirmToken(userId: string, at = Date.now()): string {
  const payload = Buffer.from(`${userId}.${at}`).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function readConfirmToken(token: string): { userId: string } | null {
  const [payload, sig] = String(token || '').split('.')
  if (!payload || !sig) return null
  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(sig)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  const [userId, ms] = Buffer.from(payload, 'base64url').toString().split('.')
  const at = Number(ms)
  if (!userId || !Number.isFinite(at) || Date.now() - at > CONFIRM_MAX_AGE_MS) return null
  return { userId }
}
