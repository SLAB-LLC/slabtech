import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { getStripe } from '@/utils/stripe'
import { LIVE_STATUSES, PRO_TRIAL_DAYS } from './plan'

export class CheckoutError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

/**
 * Stripe hosted checkout for SLAB Pro ($20/mo, STRIPE_PRICE_PRO) for one solo rep.
 * First-time subscribers get a 7-day free trial. Returns the checkout page's URL.
 * The webhook (api/billing/webhook) saves the result in user_subscriptions.
 */
export async function proCheckoutUrl(user: { id: string; email: string }, origin: string): Promise<string> {
  // SLAB Pro, $20/mo (live mode). STRIPE_PRICE_PRO overrides it, e.g. for a test-mode price.
  const price = process.env.STRIPE_PRICE_PRO || 'price_1UkZoxHbnln68isJT6LPJRN0'
  if (!price) throw new CheckoutError('Pro is not on sale yet', 503)

  const service = createServiceRoleClient()
  const [{ data: profile }, { data: sub }] = await Promise.all([
    service.from('user_profiles').select('role, is_active, companies(slug)').eq('id', user.id).single(),
    service.from('user_subscriptions').select('status, stripe_customer_id, trial_used').eq('user_id', user.id).maybeSingle(),
  ])
  if (!profile || profile.is_active === false) throw new CheckoutError('Account not found', 404)
  if (sub && LIVE_STATUSES.includes(sub.status)) throw new CheckoutError('You already have Pro', 409)

  const session = await getStripe().checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price, quantity: 1 }],
    success_url: `${origin}/pro?status=success`,
    cancel_url: `${origin}/pro?status=cancelled`,
    payment_method_collection: 'always',
    allow_promotion_codes: true,
    client_reference_id: user.id,
    ...(sub?.stripe_customer_id ? { customer: sub.stripe_customer_id } : { customer_email: user.email }),
    subscription_data: {
      metadata: { kind: 'solo_pro', user_id: user.id },
      ...(sub?.trial_used ? {} : { trial_period_days: PRO_TRIAL_DAYS }),
    },
    metadata: { kind: 'solo_pro', user_id: user.id },
  })
  if (!session.url) throw new CheckoutError('Stripe did not return a checkout link', 502)
  return session.url
}
