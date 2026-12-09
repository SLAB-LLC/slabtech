import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { getStripe } from '@/utils/stripe'
import { siteOrigin, userFromBearer } from '@/utils/solo/plan'

// POST /api/solo/portal - the app asks for the rep's Stripe billing page (change card, cancel Pro).
// Bearer token from the app -> { url }
export async function POST(request: NextRequest) {
  const user = await userFromBearer(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: sub } = await createServiceRoleClient()
    .from('user_subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!sub?.stripe_customer_id) return NextResponse.json({ error: 'No subscription yet' }, { status: 404 })
  try {
    const session = await getStripe().billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: `${siteOrigin(request)}/pro`,
    })
    return NextResponse.json({ url: session.url })
  } catch (err) {
    console.error('Solo portal failed', err)
    return NextResponse.json({ error: 'Could not open billing' }, { status: 500 })
  }
}
