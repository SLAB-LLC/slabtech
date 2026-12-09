import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { SOLO_COMPANY_SLUG, makeConfirmToken, siteOrigin } from '@/utils/solo/plan'

/**
 * POST /api/solo/signup { email, password, displayName }
 * A rep with no company makes their own free SLAB account (website /join and the app).
 *
 * - The account is always a plain rep in SLAB's house company; nothing in the request can
 *   change role, level or company.
 * - The email must be confirmed from the link we send before the account can sign in.
 * - Limits: 5 tries an hour per network, 3 a day per email (solo_signup_attempts).
 */

const PER_IP_HOUR = 5
const PER_EMAIL_DAY = 3
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = String(body?.email ?? '').trim().toLowerCase()
  const password = String(body?.password ?? '')
  const displayName = String(body?.displayName ?? '').trim().replace(/\s+/g, ' ').slice(0, 60)

  if (!EMAIL_RE.test(email) || email.length > 200) return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
  if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  if (password.length > 72) return NextResponse.json({ error: 'Password is too long' }, { status: 400 })
  if (displayName.length < 2) return NextResponse.json({ error: 'Enter your name' }, { status: 400 })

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
  await service.from('solo_signup_attempts').insert({ ip, email })

  const { data: company } = await service.from('companies').select('id').eq('slug', SOLO_COMPANY_SLUG).single()
  if (!company) {
    console.error('Solo sign-up: house company missing')
    return NextResponse.json({ error: 'Sign-up is not open yet' }, { status: 503 })
  }

  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: { display_name: displayName },
    // Access lives in app metadata, which only the server can write
    app_metadata: { role: 'user', level: 'rookie', company_id: company.id },
  })
  if (error || !data.user) {
    const taken = /already|registered|exists/i.test(error?.message || '')
    if (taken) return NextResponse.json({ error: 'That email already has an account. Sign in instead.' }, { status: 409 })
    console.error('Solo sign-up: createUser failed', error)
    return NextResponse.json({ error: 'Could not create the account' }, { status: 500 })
  }

  const { error: profileError } = await service.from('user_profiles').upsert(
    {
      id: data.user.id,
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
    await service.auth.admin.deleteUser(data.user.id).catch(() => {})
    console.error('Solo sign-up: profile failed', profileError)
    return NextResponse.json({ error: 'Could not create the account' }, { status: 500 })
  }

  const link = `${siteOrigin(request)}/join/confirm/${makeConfirmToken(data.user.id)}`
  const first = esc(displayName.split(' ')[0])
  const { error: mailError } = await new Resend(apiKey).emails.send({
    from: process.env.RESEND_FROM || 'SLAB <noreply@slabtraining.com>',
    to: [email],
    subject: 'Confirm your SLAB account',
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">
<h1 style="font-size:22px;margin:0 0 12px">You're almost in, ${first}.</h1>
<p style="font-size:15px;line-height:1.5">Tap the button to confirm your email. Then open the SLAB app and sign in.</p>
<p style="margin:24px 0"><a href="${link}" style="background:#F4711E;color:#111;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block">Confirm my email</a></p>
<p style="font-size:13px;color:#666;line-height:1.5">This link works for 3 days. If you didn't make a SLAB account, ignore this email.</p>
</div>`,
    text: `You're almost in, ${displayName.split(' ')[0]}.\n\nConfirm your email: ${link}\n\nThen open the SLAB app and sign in. This link works for 3 days. If you didn't make a SLAB account, ignore this email.`,
  })
  if (mailError) {
    // Without the email the account could never be confirmed, so take it back and let them retry
    await service.auth.admin.deleteUser(data.user.id).catch(() => {})
    console.error('Solo sign-up: confirmation email failed', mailError)
    return NextResponse.json({ error: 'We could not send the confirmation email. Try again.' }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
