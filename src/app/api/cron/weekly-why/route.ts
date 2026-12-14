import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { sendPush } from '@/utils/push'

export const maxDuration = 60

/** Summer, when reps are on the doors: May through August, Mountain time */
const SUMMER_MONTHS = [5, 6, 7, 8]

function mountainMonth(d = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { month: 'numeric', timeZone: 'America/Denver' }).format(d))
}

/** Keeps a push body short enough to show whole on a lock screen */
function clip(s: string, n = 150) {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t
}

/**
 * GET /api/cron/weekly-why - Vercel cron, Mondays 8 AM Mountain (summer time).
 * During summer, sends each rep who typed out their why (the Know your why training in the app,
 * kept in their own auth user_metadata.why) a push that quotes it back to them. Uses the 'updates'
 * notification switch, so a rep who turned those off gets nothing.
 * ?force=1 sends outside summer (testing); ?user=<id> limits it to one rep.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const force = request.nextUrl.searchParams.get('force') === '1'
  const only = request.nextUrl.searchParams.get('user')
  if (!force && !SUMMER_MONTHS.includes(mountainMonth())) return NextResponse.json({ skipped: 'not summer' })

  const service = createServiceRoleClient()
  const reps: { id: string; why: string }[] = []
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) {
      console.error('[weekly-why] list users failed:', error)
      return NextResponse.json({ error: 'Load failed' }, { status: 500 })
    }
    for (const u of data.users) {
      const why = (u.user_metadata as Record<string, unknown> | null)?.why
      if (typeof why === 'string' && why.trim() && (!only || u.id === only)) reps.push({ id: u.id, why: why.trim() })
    }
    if (data.users.length < 1000) break
  }

  let sent = 0
  for (const r of reps) {
    try {
      const res = await sendPush(service, {
        userIds: [r.id],
        title: 'Remember your why',
        body: `“${clip(r.why)}”`,
        category: 'updates',
        data: { kind: 'why' },
      })
      sent += res.sent
    } catch (e) {
      console.error('[weekly-why] push failed:', e)
    }
  }
  return NextResponse.json({ reps: reps.length, sent })
}
