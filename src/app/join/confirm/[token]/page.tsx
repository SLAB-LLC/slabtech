import Link from 'next/link'
import SoloShell from '@/components/solo/SoloShell'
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
  if (parsed) {
    const service = createServiceRoleClient()
    const { data } = await service.auth.admin.getUserById(parsed.userId)
    if (data?.user) {
      if (data.user.email_confirmed_at) ok = true
      else ok = !(await service.auth.admin.updateUserById(parsed.userId, { email_confirm: true })).error
    }
  }

  if (!ok) {
    return (
      <SoloShell>
        <h1 className="text-3xl font-black">This link has expired</h1>
        <p className="mt-3 text-[#c9c9c9]">
          Confirmation links work for 3 days. If you already confirmed, open the SLAB app and sign in. Otherwise sign up again.
        </p>
        <Link href="/join" className="mt-6 inline-block rounded-md bg-[#F4711E] px-4 py-3 font-black text-black">
          Sign up again
        </Link>
      </SoloShell>
    )
  }

  return (
    <SoloShell>
      <h1 className="text-4xl font-black leading-tight">You&apos;re in.</h1>
      <p className="mt-3 text-[#c9c9c9]">Your email is confirmed. Open the SLAB app and sign in with your email and password.</p>

      <div className="mt-8 rounded-lg border-2 border-[#F4711E] bg-[#18181a] p-6">
        <h2 className="text-2xl font-black">Try Pro free for {PRO_TRIAL_DAYS} days</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[#c9c9c9]">
          <li>The full Vault, every pitch</li>
          <li>Unlimited questions for the AI coach</li>
          <li>No ads, and audio that keeps playing in the car</li>
        </ul>
        <form method="POST" action="/api/solo/checkout" className="mt-5">
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="w-full rounded-md bg-[#F4711E] px-4 py-3 text-base font-black text-black hover:bg-[#ff8a3d]">
            Start my free trial
          </button>
        </form>
        <p className="mt-3 text-sm text-[#9a9a9a]">Then $20 a month. Cancel any time before the trial ends and you pay nothing.</p>
      </div>

      <p className="mt-6 text-sm text-[#9a9a9a]">
        Not now? The free plan is yours. You can go Pro later from your profile in the app.
      </p>
    </SoloShell>
  )
}
