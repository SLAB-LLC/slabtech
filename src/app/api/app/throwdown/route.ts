import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/utils/supabase/service-role'
import { sendPush } from '@/utils/push'
import { userFromBearer } from '@/utils/solo/plan'

/**
 * Throwdown Thursday (sql/throwdown-migration.sql): a rep calls out another rep for an XP sprint.
 * The app sends the rep's Supabase access token; every rule lives in the database functions, which
 * only this route (service role) can call.
 *
 * POST { action: 'state' }                              -> { state }
 * POST { action: 'candidates' }                         -> { candidates: [{ id, name, xp, look }] }
 * POST { action: 'challenge', opponent: <user id> }     -> { state }   pushes the rep called out
 * POST { action: 'respond', id, accept: boolean }       -> { state }   pushes the challenger
 * POST { action: 'punish', id, kind: 'hat' | 'leash' }  -> { state }   pushes the loser
 *
 * A rule that says no comes back as 400 { error: <the reason, written for the rep> }.
 * Pushes use the rank_alerts category, so the leaderboard alerts switch turns them off too.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function firstName(service: SupabaseClient, userId: string): Promise<string> {
  const { data } = await service.from('user_profiles').select('display_name').eq('id', userId).single()
  return String(data?.display_name || 'A rep').trim().split(/\s+/)[0] || 'A rep'
}

async function push(service: SupabaseClient, userId: string, title: string, body: string) {
  try {
    await sendPush(service, { userIds: [userId], title, body, category: 'rank_alerts', data: { screen: 'throwdown' } })
  } catch (err) {
    console.error('Throwdown push failed', err)
  }
}

/** Tells both reps how a fight that just ended came out */
async function announce(service: SupabaseClient, ids: unknown) {
  if (!Array.isArray(ids) || ids.length === 0) return
  const { data } = await service.from('throwdowns').select('challenger, opponent, winner, stake').in('id', ids)
  for (const t of data ?? []) {
    if (!t.winner) {
      for (const u of [t.challenger, t.opponent]) await push(service, u, 'Throwdown: it’s a tie', 'Nobody takes any XP. Run it back next Thursday.')
      continue
    }
    const loser = t.winner === t.challenger ? t.opponent : t.challenger
    const [w, l] = await Promise.all([firstName(service, t.winner), firstName(service, loser)])
    await push(service, t.winner, 'You won the throwdown', `You took ${t.stake} XP from ${l}. Open SLAB to pick their punishment.`)
    await push(service, loser, 'You lost the throwdown', `${w} took ${t.stake} XP from you and gets to pick your punishment.`)
  }
}

/** Everyone in the caller's company who is wearing a punishment right now, by the name the leaderboard shows */
async function shames(service: SupabaseClient, userId: string) {
  try {
    const { data: me } = await service.from('user_profiles').select('company_id').eq('id', userId).single()
    if (!me?.company_id) return []
    const { data: map } = await service.rpc('throwdown_shames', { p_company: me.company_id })
    const ids = Object.keys((map as Record<string, { kind: string; by: string }>) ?? {}).filter((id) => id !== userId)
    if (ids.length === 0) return []
    const { data: reps } = await service.from('user_profiles').select('id, display_name, email').in('id', ids)
    return (reps ?? []).map((r) => {
      const name = String(r.display_name || '').trim() || String(r.email || '').split('@')[0] || 'Rep'
      const parts = name.split(/\s+/)
      const short = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : name
      return { name, short, kind: map[r.id].kind, by: String(map[r.id].by).split(/\s+/)[0] }
    })
  } catch (err) {
    console.error('Throwdown shames failed', err)
    return []
  }
}

export async function POST(request: NextRequest) {
  const user = await userFromBearer(request)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const action = String(body?.action ?? 'state')
  const service = createServiceRoleClient()

  const state = async () => {
    const { data, error } = await service.rpc('throwdown_state', { p_user: user.id })
    if (error) throw error
    await announce(service, data?.settled)
    return NextResponse.json({ state: { ...data, shames: await shames(service, user.id) } })
  }
  // The database raises the rule that was broken in plain words; anything else is ours to hide
  const refuse = (error: { code?: string; message: string }) => {
    if (error.code === 'P0001') return NextResponse.json({ error: error.message }, { status: 400 })
    throw error
  }

  try {
    switch (action) {
      case 'state':
        return await state()
      case 'candidates': {
        const { data, error } = await service.rpc('throwdown_candidates', { p_user: user.id })
        if (error) throw error
        return NextResponse.json({ candidates: data ?? [] })
      }
      case 'challenge': {
        const opponent = String(body?.opponent ?? '')
        if (!UUID.test(opponent)) return NextResponse.json({ error: 'Pick a rep' }, { status: 400 })
        const { error } = await service.rpc('throwdown_challenge', { p_user: user.id, p_opponent: opponent })
        if (error) return refuse(error)
        await push(service, opponent, 'You got called out', `${await firstName(service, user.id)} wants a throwdown. Most XP by midnight wins. Accept or decline in SLAB.`)
        return await state()
      }
      case 'respond': {
        const id = String(body?.id ?? '')
        if (!UUID.test(id)) return NextResponse.json({ error: 'Call-out not found' }, { status: 400 })
        const accept = body?.accept === true
        const { data: challenger, error } = await service.rpc('throwdown_respond', { p_user: user.id, p_id: id, p_accept: accept })
        if (error) return refuse(error)
        const me = await firstName(service, user.id)
        if (typeof challenger === 'string') {
          await push(service, challenger, accept ? 'Throwdown is on' : 'Call-out declined',
            accept ? `${me} accepted. Most XP by midnight wins. Go.` : `${me} passed on your throwdown.`)
        }
        return await state()
      }
      case 'punish': {
        const id = String(body?.id ?? '')
        const kind = String(body?.kind ?? '')
        if (!UUID.test(id)) return NextResponse.json({ error: 'Throwdown not found' }, { status: 400 })
        const { data: loser, error } = await service.rpc('throwdown_punish', { p_user: user.id, p_id: id, p_kind: kind })
        if (error) return refuse(error)
        if (typeof loser === 'string') {
          const me = await firstName(service, user.id)
          await push(service, loser, kind === 'leash' ? 'You’re on a leash' : 'Wear the loser hat',
            kind === 'leash' ? `${me} is walking you on the leaderboard for 24 hours.` : `${me} put the loser hat on you for 24 hours.`)
        }
        return await state()
      }
      default:
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
  } catch (err) {
    console.error('POST /api/app/throwdown:', err)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
