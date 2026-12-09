import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { getStripe } from '@/utils/stripe'
import { LIVE_STATUSES, userFromBearer } from '@/utils/solo/plan'

/**
 * POST /api/solo/delete-account { confirm: 'DELETE' }
 * A rep deletes their own account from the app (the App Store requires this wherever people can
 * make an account themselves). Cancels their Pro subscription first, then removes the login;
 * their profile, XP and other rows go with it (ON DELETE CASCADE).
 * SLAB admins and company owners are turned away: their accounts hold other people's access.
 */
export async function POST(request: NextRequest) {
  const user = await userFromBearer(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (body?.confirm !== 'DELETE') return NextResponse.json({ error: 'Confirmation missing' }, { status: 400 })

  const service = createServiceRoleClient()
  const { data: profile } = await service.from('user_profiles').select('role').eq('id', user.id).single()
  if (profile?.role === 'super_admin' || profile?.role === 'company_admin') {
    return NextResponse.json({ error: 'Owner and admin accounts are removed by SLAB. Email support.' }, { status: 403 })
  }

  const { data: sub } = await service
    .from('user_subscriptions')
    .select('status, stripe_subscription_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (sub?.stripe_subscription_id && LIVE_STATUSES.includes(sub.status)) {
    try {
      await getStripe().subscriptions.cancel(sub.stripe_subscription_id)
    } catch (err) {
      // Never delete the login while a subscription could keep charging
      console.error('Delete account: cancelling Stripe subscription failed', err)
      return NextResponse.json({ error: 'Could not cancel your subscription. Try again or email support.' }, { status: 502 })
    }
  }

  // A few older columns point at the login without a delete rule; clear them so the delete goes through
  const cleared = await Promise.all([
    service.from('transcripts').update({ uploaded_by: null }).eq('uploaded_by', user.id),
    service.from('company_invites').update({ accepted_by_user_id: null }).eq('accepted_by_user_id', user.id),
    service.from('company_invites').update({ invited_by: null }).eq('invited_by', user.id),
    service.from('user_profiles').update({ created_by: null }).eq('created_by', user.id),
    service.from('transcript_assignments').update({ assigned_by: null }).eq('assigned_by', user.id),
    service.from('notification_log').update({ sent_by: null }).eq('sent_by', user.id),
  ])
  for (const r of cleared) if (r.error) console.error('Delete account: clearing a reference failed', r.error)

  const { error } = await service.auth.admin.deleteUser(user.id)
  if (error) {
    console.error('Delete account failed', error)
    return NextResponse.json({ error: 'Could not delete the account. Email support.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
