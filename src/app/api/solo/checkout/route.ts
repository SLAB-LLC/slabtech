import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { CheckoutError, proCheckoutUrl } from '@/utils/solo/checkout'
import { readConfirmToken, siteOrigin, userFromBearer } from '@/utils/solo/plan'

/**
 * POST /api/solo/checkout - start SLAB Pro on Stripe's hosted checkout page.
 *
 * Two callers, neither needs a website sign-in (a second sign-in would end the app's session,
 * see sql/login-sharing-protection.sql):
 *   - the app, with the rep's access token as a bearer token -> { url }
 *   - the /join/confirm page, a plain form post with the rep's email confirmation token -> redirect
 */
export async function POST(request: NextRequest) {
  try {
    const bearer = await userFromBearer(request)
    if (bearer) {
      return NextResponse.json({ url: await proCheckoutUrl(bearer, siteOrigin(request)) })
    }

    const type = request.headers.get('content-type') || ''
    if (type.includes('form')) {
      const token = String((await request.formData()).get('token') || '')
      const parsed = readConfirmToken(token)
      if (!parsed) return NextResponse.redirect(`${siteOrigin(request)}/pro?status=expired`, 303)
      const { data } = await createServiceRoleClient().auth.admin.getUserById(parsed.userId)
      const user = data?.user
      if (!user?.email || !user.email_confirmed_at) return NextResponse.redirect(`${siteOrigin(request)}/pro?status=expired`, 303)
      try {
        return NextResponse.redirect(await proCheckoutUrl({ id: user.id, email: user.email }, siteOrigin(request)), 303)
      } catch (err) {
        const code = err instanceof CheckoutError && err.status === 409 ? 'already' : 'error'
        if (code === 'error') console.error('Solo checkout (form) failed', err)
        return NextResponse.redirect(`${siteOrigin(request)}/pro?status=${code}`, 303)
      }
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  } catch (err) {
    if (err instanceof CheckoutError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Solo checkout failed', err)
    return NextResponse.json({ error: 'Could not start checkout' }, { status: 500 })
  }
}
