import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { sendPush } from '@/utils/push'

/**
 * Leaderboard props pushes (sql/rep-props-migration.sql).
 *
 * When a rep gives a teammate props in the app, give_props() saves it with a pending push. The app
 * calls this right after, with the rep's Supabase access token, and this sends every pending props
 * push in SLAB. Claiming is atomic, so two calls never push the same prop twice.
 *
 * POST -> { sent: number, props: number }
 */
export async function POST(request: NextRequest) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const service = createServiceRoleClient()
    const { data, error } = await service.rpc('claim_props_pushes', { p_limit: 100 })
    if (error) throw error
    const props = (data ?? []) as { id: string; user_id: string; title: string; body: string }[]

    let sent = 0
    for (const p of props) {
      const res = await sendPush(service, {
        userIds: [p.user_id],
        title: p.title,
        body: p.body,
        // sendPush skips reps who turned notification_preferences.props_alerts off
        category: 'props_alerts',
        data: { propId: p.id, screen: 'leaderboard' },
      })
      sent += res.sent
    }
    return NextResponse.json({ sent, props: props.length })
  } catch (error) {
    console.error('POST /api/app/props:', error)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
