import type { Metadata } from 'next'
import Link from 'next/link'
import SoloShell from '@/components/solo/SoloShell'
import ProCard from '@/components/solo/ProCard'
import PlanTable from '@/components/solo/PlanTable'
import { PRO_TRIAL_DAYS } from '@/utils/solo/plan'

export const metadata: Metadata = {
  title: 'SLAB plans: Free and Pro',
  description: 'SLAB Free and SLAB Pro for door-to-door reps training on their own.',
}

// Stripe sends reps back here: ?status=success after checkout, cancelled if they left it (api/solo/checkout)
const NOTES: Record<string, { title: string; body: string }> = {
  cancelled: { title: 'CHECKOUT CANCELLED', body: 'No charge made. Go Pro any time from your profile in the app.' },
  already: { title: 'ALREADY PRO', body: 'Manage your plan from your profile in the app.' },
  expired: { title: 'LINK EXPIRED', body: 'Open the SLAB app and go Pro from your profile.' },
  error: { title: 'CHECKOUT DID NOT START', body: 'Try again from your profile in the app.' },
}

export default async function ProPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams

  if (status === 'success') {
    return (
      <SoloShell foot={[`${PRO_TRIAL_DAYS}-DAY TRIAL ON`, '$0 TODAY']}>
        <h1 className="crt-big" style={{ marginTop: 40 }}>
          PRO
          <br />
          UNLOCKED
        </h1>
        <div style={{ textAlign: 'center' }}>
          <span className="crt-badge">★ SLAB PRO ★</span>
        </div>
        <p className="crt-p" style={{ marginTop: 18 }}>
          You have Pro. Open the SLAB app. Still says Free? Close it all the way and open it again.
        </p>
        <p className="crt-small">Manage or cancel any time from your profile in the app.</p>
      </SoloShell>
    )
  }

  const note = status ? NOTES[status] : undefined
  return (
    <SoloShell wide foot={['CANCEL ANYTIME', 'US ONLY']}>
      <h1 className="crt-h" style={{ marginTop: 12 }}>
        CHOOSE YOUR LOADOUT
      </h1>
      {note && (
        <div className="crt-box" style={{ padding: 12, margin: '6px auto 14px', maxWidth: 440 }} role="status">
          <p className="crt-p" style={{ margin: 0, fontSize: 12 }}>
            &gt; {note.title}
            <br />
            {note.body}
          </p>
        </div>
      )}
      <div className="plan-grid">
        <div className="plan-pro">
          <ProCard
            action={
              <Link href="/join" className="crt-go" style={{ marginTop: 0 }}>
                &gt; START FREE TRIAL_
              </Link>
            }
            note={
              <p className="crt-small" style={{ marginTop: 10 }}>
                Make your free account, then start the trial from the confirm email or the app.
              </p>
            }
          />
        </div>
        <div>
          <PlanTable />
          <Link href="/join" className="crt-go ghost">
            &gt; OR JOIN FREE_
          </Link>
          <p className="crt-small">
            Already playing? Go Pro from your profile in the app.
            <br />
            Pro renews monthly until you cancel; you keep it to the end of the month you paid for.
            <br />
            On a company team? Your company&apos;s plan already gives you Pro.
          </p>
        </div>
      </div>
    </SoloShell>
  )
}
