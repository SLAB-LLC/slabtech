import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { SIGNUP_CODE_MINUTES, SOLO_COMPANY_SLUG, makeConfirmToken, newSignupCode, siteOrigin } from '@/utils/solo/plan'
import { resendFrom } from '@/utils/email/from'
import { WEAK_PASSWORD_MESSAGE, isWeakPasswordError, looksTooCommon } from '@/utils/auth/weak-password'

/**
 * POST /api/solo/signup { email, password, displayName, via?, industry? }
 * A rep with no company makes their own free SLAB account (website /join and the app).
 * The website confirms the email with a link. The app sends via:'code' and gets a 6-digit code
 * by email instead, which it hands to /api/solo/verify-code.
 *
 * - The account is always a plain rep in SLAB's house company; nothing in the request can
 *   change role, level or company.
 * - The email must be confirmed (link or code) before the account can sign in.
 * - A sign-up that was never confirmed can be started again from the app: it gets a new code
 *   and the new password. A confirmed account is never touched.
 * - Limits: 5 tries an hour per network, 3 a day per email (solo_signup_attempts). A try turned down
 *   because the password is in known leaks does not count, so picking a better one is never locked out.
 */

const PER_IP_HOUR = 5
const PER_EMAIL_DAY = 3
// The SLAB logo across the top of every sign-up email (public/email/slab-logo.png, on its own dark band)
const EMAIL_LOGO = `<div style="background:#0b0b0d;padding:18px 24px;text-align:center"><img src="https://www.slabtraining.com/email/slab-logo.png" width="170" alt="SLAB" style="display:inline-block;width:170px;height:auto;border:0"></div>`
const INDUSTRIES = ['pest', 'solar', 'fiber', 'roofing', 'alarms']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = String(body?.email ?? '').trim().toLowerCase()
  const password = String(body?.password ?? '')
  const displayName = String(body?.displayName ?? '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const viaCode = body?.via === 'code'
  const industry = INDUSTRIES.includes(String(body?.industry)) ? String(body.industry) : null

  if (!EMAIL_RE.test(email) || email.length > 200) return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
  if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  if (password.length > 72) return NextResponse.json({ error: 'Password is too long' }, { status: 400 })
  if (displayName.length < 2) return NextResponse.json({ error: 'Enter your name' }, { status: 400 })
  // Checked before a try is counted, so an obvious one costs nothing
  if (looksTooCommon(password)) return NextResponse.json({ error: WEAK_PASSWORD_MESSAGE, code: 'weak_password' }, { status: 422 })

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.error('Solo sign-up: RESEND_API_KEY missing, cannot send confirmation emails')
    return NextResponse.json({ error: 'Sign-up is not open yet' }, { status: 503 })
  }

  const service = createServiceRoleClient()
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown'

  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const dayAgo = new Date(Date.now() - 86400_000).toISOString()
  const [{ count: byIp }, { count: byEmail }] = await Promise.all([
    service.from('solo_signup_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', hourAgo),
    service.from('solo_signup_attempts').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', dayAgo),
  ])
  if ((byIp ?? 0) >= PER_IP_HOUR || (byEmail ?? 0) >= PER_EMAIL_DAY) {
    return NextResponse.json({ error: 'Too many tries. Wait a bit and try again.' }, { status: 429 })
  }
  const { data: attempt } = await service.from('solo_signup_attempts').insert({ ip, email }).select('id').maybeSingle()
  // A try that failed on our side (the email would not send) does not count against the rep
  const forgetAttempt = async () => { if (attempt?.id) await service.from('solo_signup_attempts').delete().eq('id', attempt.id) }

  const { data: company } = await service.from('companies').select('id').eq('slug', SOLO_COMPANY_SLUG).single()
  if (!company) {
    console.error('Solo sign-up: house company missing')
    return NextResponse.json({ error: 'Sign-up is not open yet' }, { status: 503 })
  }

  const userMeta = industry ? { display_name: displayName, industry } : { display_name: displayName }
  let userId: string
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: userMeta,
    // Access lives in app metadata, which only the server can write
    app_metadata: { role: 'user', level: 'rookie', company_id: company.id },
  })
  if (isWeakPasswordError(error)) {
    await forgetAttempt()
    return NextResponse.json({ error: WEAK_PASSWORD_MESSAGE, code: 'weak_password' }, { status: 422 })
  }
  if (error || !data.user) {
    const taken = /already|registered|exists/i.test(error?.message || '')
    if (!taken) {
      console.error('Solo sign-up: createUser failed', error)
      return NextResponse.json({ error: 'Could not create the account' }, { status: 500 })
    }
    // In the app, a free sign-up that never got confirmed can start over (new code, new password)
    const { data: prof } = await service.from('user_profiles').select('id, company_id').eq('email', email).maybeSingle()
    const { data: old } = prof ? await service.auth.admin.getUserById(prof.id) : { data: null }
    const restart = viaCode && prof && prof.company_id === company.id && old?.user && !old.user.email_confirmed_at && !old.user.last_sign_in_at
    if (!restart) return NextResponse.json({ error: 'That email already has an account. Sign in instead.' }, { status: 409 })
    const { error: updateError } = await service.auth.admin.updateUserById(prof.id, { password, user_metadata: userMeta })
    if (isWeakPasswordError(updateError)) {
      await forgetAttempt()
      return NextResponse.json({ error: WEAK_PASSWORD_MESSAGE, code: 'weak_password' }, { status: 422 })
    }
    if (updateError) {
      console.error('Solo sign-up: restart failed', updateError)
      return NextResponse.json({ error: 'Could not create the account' }, { status: 500 })
    }
    await service.from('user_profiles').update({ display_name: displayName, updated_at: new Date().toISOString() }).eq('id', prof.id)
    userId = prof.id
  } else {
    userId = data.user.id
    const { error: profileError } = await service.from('user_profiles').upsert(
      {
        id: userId,
        email,
        display_name: displayName,
        role: 'user',
        level: 'rookie',
        company_id: company.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    )
    if (profileError) {
      await service.auth.admin.deleteUser(userId).catch(() => {})
      console.error('Solo sign-up: profile failed', profileError)
      return NextResponse.json({ error: 'Could not create the account' }, { status: 500 })
    }
  }

  const first = esc(displayName.split(' ')[0])

  if (viaCode) {
    const { code, stored } = newSignupCode(userId)
    const { error: codeError } = await service.auth.admin.updateUserById(userId, { app_metadata: { signup_code: stored } })
    const { error: codeMailError } = codeError
      ? { error: codeError }
      : await new Resend(apiKey).emails.send({
          from: resendFrom(),
          to: [email],
          subject: `${code} is your SLAB code`,
          html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#111">
${EMAIL_LOGO}
<div style="padding:24px">
<h1 style="font-size:22px;margin:0 0 12px">You're almost in, ${first}.</h1>
<p style="font-size:15px;line-height:1.5">Type this code into the SLAB app:</p>
<p style="margin:20px 0;font-size:34px;font-weight:bold;letter-spacing:8px;color:#F4711E">${code}</p>
<p style="font-size:13px;color:#666;line-height:1.5">The code works for ${SIGNUP_CODE_MINUTES} minutes. If you didn't make a SLAB account, ignore this email.</p>
</div>
</div>`,
          text: `You're almost in, ${displayName.split(' ')[0]}.\n\nYour SLAB code: ${code}\n\nType it into the SLAB app. It works for ${SIGNUP_CODE_MINUTES} minutes. If you didn't make a SLAB account, ignore this email.`,
        })
    if (codeMailError) {
      console.error('Solo sign-up: code email failed', codeMailError)
      // Keep the reason on the account (server-only) so a failed send can be diagnosed
      const reason = String((codeMailError as { message?: string })?.message || codeMailError).slice(0, 300)
      await service.auth.admin.updateUserById(userId, { app_metadata: { signup_mail_error: reason } }).then(() => {}, () => {})
      await forgetAttempt()
      return NextResponse.json({ error: 'We could not send your code. Try again.' }, { status: 502 })
    }
    return NextResponse.json({ ok: true, via: 'code' })
  }

  const link = `${siteOrigin(request)}/join/confirm/${makeConfirmToken(userId)}`
  const { error: mailError } = await new Resend(apiKey).emails.send({
    from: resendFrom(),
    to: [email],
    subject: 'Confirm your SLAB account',
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#111">
${EMAIL_LOGO}
<div style="padding:24px">
<h1 style="font-size:22px;margin:0 0 12px">You're almost in, ${first}.</h1>
<p style="font-size:15px;line-height:1.5">Tap the button to confirm your email. Then open the SLAB app and sign in.</p>
<p style="margin:24px 0"><a href="${link}" style="background:#F4711E;color:#111;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block">Confirm my email</a></p>
<p style="font-size:13px;color:#666;line-height:1.5">This link works for 3 days. If you didn't make a SLAB account, ignore this email.</p>
</div>
</div>`,
    text: `You're almost in, ${displayName.split(' ')[0]}.\n\nConfirm your email: ${link}\n\nThen open the SLAB app and sign in. This link works for 3 days. If you didn't make a SLAB account, ignore this email.`,
  })
  if (mailError) {
    // Without the email the account could never be confirmed, so take it back and let them retry
    await service.auth.admin.deleteUser(userId).catch(() => {})
    console.error('Solo sign-up: confirmation email failed', mailError)
    await forgetAttempt()
    return NextResponse.json({ error: 'We could not send the confirmation email. Try again.' }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
