import Link from 'next/link'
import SoloShell from '@/components/solo/SoloShell'
import ProCard from '@/components/solo/ProCard'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { PRO_TRIAL_DAYS, readConfirmToken } from '@/utils/solo/plan'

export const dynamic = 'force-dynamic'

// Landing page for the "Confirm your SLAB account" email (api/solo/signup).
// Opening it confirms the email. From here the rep can also start the Pro trial without
// signing in on the website: the token in the link stands in for a sign-in at checkout.
export default async function ConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const parsed = readConfirmToken(token)
  let ok = false
  let name = ''
  if (parsed) {
    const service = createServiceRoleClient()
    const { data } = await service.auth.admin.getUserById(parsed.userId)
    if (data?.user) {
      name = String(data.user.user_metadata?.display_name || data.user.user_metadata?.full_name || '').trim()
      if (data.user.email_confirmed_at) ok = true
      else ok = !(await service.auth.admin.updateUserById(parsed.userId, { email_confirm: true })).error
    }
  }

  if (!ok) {
    return (
      <SoloShell foot={['LINK EXPIRED', 'DOORS ONLINE']}>
        <h1 className="crt-big" style={{ fontSize: 20 }}>
          LINK
          <br />
          EXPIRED
        </h1>
        <p className="crt-p">
          Confirmation links work for 3 days. Already confirmed? Open the SLAB app and log on. Otherwise sign up again.
        </p>
        <Link href="/join" className="crt-go">
          &gt; SIGN UP AGAIN_
        </Link>
      </SoloShell>
    )
  }

  return (
    <SoloShell foot={[name ? `RECRUIT: ${name.toUpperCase().slice(0, 18)}` : 'RECRUIT CONFIRMED', 'RANK: ROOKIE']}>
      <h1 className="crt-big">
        ACCESS
        <br />
        GRANTED
      </h1>
      <p className="crt-p">Email confirmed. Open the SLAB app and log on with your email and passcode.</p>

      <ProCard
        action={
          <form method="POST" action="/api/solo/checkout">
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="crt-go" style={{ marginTop: 0 }}>
              &gt; START FREE TRIAL_
            </button>
          </form>
        }
        note={<p className="crt-small" style={{ marginTop: 10 }}>Then $20/mo. Cancel before day {PRO_TRIAL_DAYS} and pay nothing.</p>}
      />
      <p className="crt-small">Not now? The free plan is yours. You can go Pro later from your profile in the app.</p>
    </SoloShell>
  )
}
