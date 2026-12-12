import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { SIGNUP_CODE_MAX_TRIES, signupCodeMatches, type SignupCode } from '@/utils/solo/plan'

/**
 * POST /api/solo/verify-code { email, code }
 * The app's last sign-up step: the rep types the 6-digit code from the email that
 * /api/solo/signup (via:'code') sent. A right code confirms the email, and the app then signs
 * in with the email and password the rep just chose.
 *
 * - A code lasts 30 minutes and dies after 5 wrong tries; the rep then asks for a new one.
 * - Every failure reads the same, so the answer never says whether an email has an account.
 */

const WRONG = 'That code is not right. Check the email and try again.'

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = String(body?.email ?? '').trim().toLowerCase()
  const code = String(body?.code ?? '').replace(/\D/g, '')
  if (!email || code.length !== 6) return NextResponse.json({ error: WRONG }, { status: 400 })

  const service = createServiceRoleClient()
  const { data: prof } = await service.from('user_profiles').select('id').eq('email', email).maybeSingle()
  if (!prof) return NextResponse.json({ error: WRONG }, { status: 400 })
  const { data } = await service.auth.admin.getUserById(prof.id)
  const user = data?.user
  if (!user) return NextResponse.json({ error: WRONG }, { status: 400 })
  if (user.email_confirmed_at) return NextResponse.json({ ok: true })

  const stored = user.app_metadata?.signup_code as SignupCode | undefined
  if (!stored?.hash) return NextResponse.json({ error: WRONG }, { status: 400 })
  if (Date.now() > stored.exp || stored.tries >= SIGNUP_CODE_MAX_TRIES) {
    return NextResponse.json({ error: 'That code has expired. Ask for a new one.', expired: true }, { status: 400 })
  }

  if (!signupCodeMatches(user.id, code, stored)) {
    await service.auth.admin.updateUserById(user.id, { app_metadata: { signup_code: { ...stored, tries: stored.tries + 1 } } })
    return NextResponse.json({ error: WRONG }, { status: 400 })
  }

  const { error } = await service.auth.admin.updateUserById(user.id, { email_confirm: true, app_metadata: { signup_code: null } })
  if (error) {
    console.error('Solo verify-code: confirm failed', error)
    return NextResponse.json({ error: 'Could not confirm your email. Try again.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
