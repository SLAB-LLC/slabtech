import { NextRequest, NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { getStripe } from '@/utils/stripe'

const iso = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000).toISOString() : null)

/**
 * Keeps user_subscriptions in step with a solo rep's SLAB Pro subscription
 * (sql/solo-plans-migration.sql). Stripe's status is stored as is; trialing, active and
 * past_due count as Pro. trial_used only ever turns on, so a second sign-up gets no second trial.
 */
async function saveSoloSubscription(sub: Stripe.Subscription, userIdHint?: string | null): Promise<boolean> {
  const userId = userIdHint || sub.metadata?.user_id
  if (!userId) return true
  const service = createServiceRoleClient()
  // Events can arrive out of order: never let an older subscription overwrite a newer one
  const { data: existing } = await service
    .from('user_subscriptions')
    .select('stripe_subscription_id, status, trial_used')
    .eq('user_id', userId)
    .maybeSingle()
  const ended = sub.status === 'canceled' || sub.status === 'incomplete_expired'
  if (existing?.stripe_subscription_id && existing.stripe_subscription_id !== sub.id && ended) return true

  const item = sub.items?.data?.[0] as (Stripe.SubscriptionItem & { current_period_end?: number }) | undefined
  const periodEnd = item?.current_period_end ?? (sub as Stripe.Subscription & { current_period_end?: number }).current_period_end
  const { error } = await service.from('user_subscriptions').upsert(
    {
      user_id: userId,
      plan: 'pro',
      status: sub.status,
      stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null,
      stripe_subscription_id: sub.id,
      trial_end: iso(sub.trial_end),
      current_period_end: iso(periodEnd),
      cancel_at_period_end: !!sub.cancel_at_period_end,
      trial_used: !!existing?.trial_used || !!sub.trial_end || sub.status === 'active',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  )
  // The rep deleted their account (api/solo/delete-account): nothing left to update
  if (error?.code === '23503') return true
  if (error) console.error('Saving solo subscription failed:', error)
  return !error
}

// POST /api/billing/webhook - Stripe tells us when a company's subscription starts or ends.
// Add this URL in Stripe (Developers > Webhooks) with the events below, and put its
// signing secret in STRIPE_WEBHOOK_SECRET.
export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const signature = request.headers.get('stripe-signature')
  if (!secret || !signature) return NextResponse.json({ error: 'Not configured' }, { status: 400 })

  let event: Stripe.Event
  try {
    event = getStripe().webhooks.constructEvent(await request.text(), signature, secret)
  } catch (err) {
    console.error('Stripe webhook signature failed:', err)
    return NextResponse.json({ error: 'Bad signature' }, { status: 400 })
  }

  const service = createServiceRoleClient()

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object
      // A solo rep starting SLAB Pro (api/solo/checkout), not a company
      if (session.metadata?.kind === 'solo_pro') {
        const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
        const userId = session.client_reference_id || session.metadata.user_id
        if (subId && userId) {
          const saved = await saveSoloSubscription(await getStripe().subscriptions.retrieve(subId), userId)
          if (!saved) return NextResponse.json({ error: 'Save failed' }, { status: 500 })
        }
        break
      }
      const companyId = session.client_reference_id || session.metadata?.company_id
      if (!companyId) break
      const { error } = await service
        .from('companies')
        .update({
          stripe_customer_id: typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
          stripe_subscription_id:
            typeof session.subscription === 'string' ? session.subscription : session.subscription?.id ?? null,
          billing_status: 'active',
          ...(session.customer_details?.email ? { billing_email: session.customer_details.email } : {}),
        })
        .eq('id', companyId)
      // Usage billing starts today unless a start date was already set (e.g. Ace: 2027-01-01)
      if (!error) {
        await service
          .from('companies')
          .update({ billing_start_date: new Date().toISOString().slice(0, 10) })
          .eq('id', companyId)
          .is('billing_start_date', null)
      }
      if (error) {
        console.error('Saving Stripe checkout failed:', error)
        return NextResponse.json({ error: 'Save failed' }, { status: 500 })
      }
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = event.data.object
      if (sub.metadata?.kind === 'solo_pro' && !(await saveSoloSubscription(sub))) {
        return NextResponse.json({ error: 'Save failed' }, { status: 500 })
      }
      break
    }
    case 'customer.subscription.deleted': {
      const sub = event.data.object
      if (sub.metadata?.kind === 'solo_pro') {
        if (!(await saveSoloSubscription(sub))) return NextResponse.json({ error: 'Save failed' }, { status: 500 })
        break
      }
      await service.from('companies').update({ billing_status: 'cancelled' }).eq('stripe_subscription_id', sub.id)
      break
    }
  }

  return NextResponse.json({ received: true })
}
