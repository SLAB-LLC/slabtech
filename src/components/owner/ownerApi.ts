import { createClient } from '@/utils/supabase/client'

/**
 * The Owner tools on the website, on the same calls as the app's Owner view (slab-mobile src/game/owner.ts):
 * the roster and teams come from company_roster() and change through manage_rep / save_team / invite_rep
 * (sql/owner-tools-migration.sql), so the rules are the database's, not this page's: owners act only inside
 * their own company, never on SLAB admins, never change their own role or turn themselves off; managers only
 * see and set the level of reps on teams they manage.
 */

export interface RosterRep {
  id: string
  name: string
  email: string
  role: string
  level: 'rookie' | 'vet'
  active: boolean
  teamId: string | null
  weekXp: number
  totalXp: number
  lessons: number
  vaultMinutes: number
  bosses: string[]
  seasonStart: string | null
  streak: number
  lastActive: string | null
}

export interface RosterTeam {
  id: string
  name: string
  /** The first manager (older builds read only this) */
  managerId: string | null
  /** Every manager of the team, first one first (sql/team-managers-migration.sql) */
  managerIds?: string[]
  goal: number
}

/** A team's managers, falling back to managerId before the multi-manager SQL is run */
export const teamManagers = (t: RosterTeam): string[] => (t.managerIds ?? (t.managerId ? [t.managerId] : []))

export interface RosterInvite {
  id: string
  email: string
  role: string
  /** Rookie or vet, once sql/invite-level.sql adds it to company_roster() */
  level?: 'rookie' | 'vet' | null
  teamId: string | null
  expiresAt: string
}

export interface Roster {
  seats: number | null
  teams: RosterTeam[]
  reps: RosterRep[]
  invites: RosterInvite[]
}

export interface TrainingRules {
  units: { name: string; req: boolean; due?: string }[]
  books: { t: string; req: boolean }[]
  pass: number
  bossPass: number
}

/** What the app's Training tab starts from when a company hasn't saved its own (slab-mobile game OW_TRAIN) */
export const DEFAULT_TRAINING: TrainingRules = {
  units: [
    { name: 'Intro', req: true, due: 'Week 1' },
    { name: 'Building value', req: true, due: 'Week 2' },
    { name: 'Explaining price', req: true, due: 'Week 3' },
    { name: 'Closing', req: true, due: 'Week 4' },
    { name: 'Contract', req: false, due: 'Week 5' },
  ],
  books: [
    { t: 'Door-to-Door Millionaire', req: true },
    { t: 'Extreme Ownership', req: true },
    { t: 'Atomic Habits', req: false },
    { t: 'Grit', req: false },
    { t: 'Relentless', req: false },
  ],
  pass: 80,
  bossPass: 70,
}

function fail(error: { message?: string } | null): never {
  throw new Error(error?.message || 'Something went wrong')
}

export async function loadRoster(): Promise<Roster> {
  const { data, error } = await createClient().rpc('company_roster')
  if (error) fail(error)
  const d = (data || {}) as Partial<Roster>
  return { seats: d.seats ?? null, teams: d.teams ?? [], reps: d.reps ?? [], invites: d.invites ?? [] }
}

/** Role, level, team and on/off for one rep. Leave a field out to keep it; teamId null takes them off their team. */
export async function manageRep(p: { id: string; role?: string; level?: string; teamId?: string | null; active?: boolean }) {
  const { error } = await createClient().rpc('manage_rep', {
    p_target: p.id,
    p_role: p.role ?? null,
    p_level: p.level ?? null,
    p_team: p.teamId || null,
    p_clear_team: p.teamId === null || p.teamId === '',
    p_active: typeof p.active === 'boolean' ? p.active : null,
  })
  if (error) fail(error)
}

export async function saveTeam(p: { id?: string | null; name: string; managerIds: string[]; goal?: number }) {
  const { data, error } = await createClient().rpc('save_team', {
    p_id: p.id || null,
    p_name: p.name,
    p_manager: p.managerIds[0] ?? null,
    p_goal: p.goal ?? null,
    p_managers: p.managerIds,
  })
  if (error) fail(error)
  return data as string
}

/** A 7-day invite link for a new rep (inviting the same email again makes a fresh link) */
export async function inviteRep(p: { email: string; role?: string; level?: string; teamId?: string | null }) {
  const { data: token, error } = await createClient().rpc('invite_rep', {
    p_email: p.email,
    p_role: p.role || 'user',
    p_level: p.level || 'rookie',
    p_team: p.teamId || null,
  })
  if (error) fail(error)
  return `${window.location.origin}/invite/${token}`
}

/** Pushes go through the same endpoint the app uses, which takes the Supabase access token */
async function siteFetch(path: string, init: RequestInit = {}) {
  const { data } = await createClient().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sign in again to send that')
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error || `Couldn't reach SLAB (${res.status})`)
  return body
}

export const notify = (p: { title: string; body: string; to: 'all' | 'team' | 'rep'; teamId?: string; repId?: string }) =>
  siteFetch('/api/company/notify', { method: 'POST', body: JSON.stringify(p) }) as Promise<{ reach: number; sent: number }>

export interface SentAnnouncement {
  id: string
  title: string
  body: string
  target_type: 'company' | 'team' | 'user'
  target_id: string | null
  created_at: string
}

export const sentList = () =>
  siteFetch('/api/company/notify').then((b) => (b.sent ?? []) as SentAnnouncement[])

/** The app's Training tab settings, kept in company_app_config.features.training */
export async function loadTraining(companyId: string): Promise<TrainingRules> {
  const { data, error } = await createClient()
    .from('company_app_config')
    .select('features')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) fail(error)
  const t = (data?.features as Record<string, unknown> | null)?.training as Partial<TrainingRules> | undefined
  // Matched by position, the way the app reads it
  return {
    units: DEFAULT_TRAINING.units.map((u, i) => ({ ...u, ...(t?.units?.[i] || {}), name: t?.units?.[i]?.name || u.name })),
    books: DEFAULT_TRAINING.books.map((b, i) => ({ ...b, ...(t?.books?.[i] || {}), t: t?.books?.[i]?.t || b.t })),
    pass: t?.pass ?? DEFAULT_TRAINING.pass,
    bossPass: t?.bossPass ?? DEFAULT_TRAINING.bossPass,
  }
}

export async function saveTraining(companyId: string, training: TrainingRules) {
  const supabase = createClient()
  const { data: row, error } = await supabase.from('company_app_config').select('features').eq('company_id', companyId).maybeSingle()
  if (error) fail(error)
  const features = { ...((row?.features as Record<string, unknown>) || {}), training }
  const { error: upErr } = row
    ? await supabase.from('company_app_config').update({ features }).eq('company_id', companyId)
    : await supabase.from('company_app_config').insert({ company_id: companyId, features })
  if (upErr) fail(upErr)
}

// ---- display helpers ----

export const isOwnerRole = (role: string) => role === 'company_admin' || role === 'super_admin'

export const roleName = (role: string) =>
  role === 'super_admin' ? 'SLAB admin' : role === 'company_admin' ? 'Owner' : role === 'manager' ? 'Manager' : 'Rep'

export function daysSince(iso: string | null) {
  if (!iso) return null
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5))
}

export function lastSeen(iso: string | null) {
  const d = daysSince(iso)
  if (d === null) return 'Never'
  if (d === 0) return 'Today'
  if (d === 1) return 'Yesterday'
  return `${d} days ago`
}
