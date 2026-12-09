import type { Metadata } from 'next'
import Link from 'next/link'
import SoloShell from '@/components/solo/SoloShell'
import { PRO_TRIAL_DAYS } from '@/utils/solo/plan'

export const metadata: Metadata = {
  title: 'SLAB plans: Free and Pro',
  description: 'SLAB Free and SLAB Pro for door-to-door reps training on their own.',
}

const ROWS: [string, string, string][] = [
  ['The Lab training street', 'All of it', 'All of it'],
  ['The Vault (real recorded doors)', 'A sampler', 'Everything'],
  ['Audio when you close the app', 'Stops', 'Keeps playing'],
  ['AI coach', '1 question a day', 'Unlimited'],
  ['Ads', 'Yes', 'None'],
  ['Daily Door and streaks', 'Yes', 'Yes, plus 2 streak freezes a month'],
  ['Call-outs', 'Accept only', 'Start and accept'],
  ['Slots', 'Spins you earn', 'Spins you earn, plus a free spin every day'],
  ['Leaderboard', 'Yes', 'Yes, with a Pro badge and Pro-only gear'],
]

const NOTES: Record<string, { title: string; body: string }> = {
  success: { title: 'You have Pro.', body: 'Open the SLAB app. If it still says Free, close it and open it again.' },
  cancelled: { title: 'No charge made.', body: 'You left checkout before finishing. You can start Pro any time from your profile in the app.' },
  already: { title: 'You already have Pro.', body: 'Manage your plan from your profile in the app.' },
  expired: { title: 'That link has expired.', body: 'Open the SLAB app and go Pro from your profile.' },
  error: { title: 'Checkout did not start.', body: 'Try again from your profile in the app.' },
}

export default async function ProPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const note = status ? NOTES[status] : undefined
  return (
    <SoloShell wide>
      {note && (
        <div className="mb-8 rounded-lg border border-[#F4711E] bg-[#18181a] p-5" role="status">
          <h2 className="text-xl font-black">{note.title}</h2>
          <p className="mt-1 text-[#c9c9c9]">{note.body}</p>
        </div>
      )}
      <h1 className="text-4xl font-black leading-tight sm:text-5xl">Train like the top reps. Start free.</h1>
      <p className="mt-3 max-w-2xl text-[#c9c9c9]">
        SLAB is a game built from real doors. Play free for as long as you want. Go Pro for $20 a month when you want all of it,
        with the first {PRO_TRIAL_DAYS} days free.
      </p>

      <div className="mt-8 overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left text-[15px]">
          <thead>
            <tr>
              <th className="border-b border-[#3a3a3d] p-3" />
              <th className="border-b border-[#3a3a3d] p-3 text-lg font-black">Free</th>
              <th className="border-b border-[#F4711E] bg-[#2a1a10] p-3 text-lg font-black text-[#F4711E]">Pro, $20/mo</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, free, pro]) => (
              <tr key={label}>
                <td className="border-b border-[#2a2a2c] p-3 font-semibold">{label}</td>
                <td className="border-b border-[#2a2a2c] p-3 text-[#c9c9c9]">{free}</td>
                <td className="border-b border-[#2a2a2c] bg-[#2a1a10] p-3">{pro}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <Link href="/join" className="rounded-md bg-[#F4711E] px-5 py-3 text-base font-black text-black hover:bg-[#ff8a3d]">
          Create free account
        </Link>
        <p className="text-sm text-[#9a9a9a]">Already playing? Go Pro from your profile in the app.</p>
      </div>

      <p className="mt-10 max-w-2xl text-sm text-[#9a9a9a]">
        Pro renews every month until you cancel. Cancel any time from your profile in the app; you keep Pro until the end of the
        month you paid for. On a company team? Your company&apos;s plan already gives you Pro.
      </p>
    </SoloShell>
  )
}
