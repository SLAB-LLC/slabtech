'use client'

import { useState } from 'react'
import { saveTeam, teamManagers, type Roster, type RosterTeam } from './ownerApi'
import type { Flash, Me } from './OwnerConsole'

const inputClass =
  'border border-gray-300 rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-success-gold w-full'

interface Props {
  me: Me
  roster: Roster
  reload: () => Promise<void>
  flash: Flash
  showTeam: (id: string) => void
}

export function TeamsTab({ me, roster, reload, flash, showTeam }: Props) {
  // Anyone in the company can lead a team (picking a rep makes them a manager); SLAB admins can't be picked
  const leaders = roster.reps.filter((r) => r.role !== 'super_admin' || r.id === me.id)

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        Each team has one or more managers and a weekly XP goal. Managers see their team in the app&apos;s My Team and can set rookie or vet,
        nudge reps and send shout-outs. Move reps between teams on the Roster.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {roster.teams.map((t) => (
          <TeamCard key={t.id} team={t} roster={roster} leaders={leaders} me={me} reload={reload} flash={flash} showTeam={showTeam} />
        ))}
        <TeamCard key="new" team={null} roster={roster} leaders={leaders} me={me} reload={reload} flash={flash} showTeam={showTeam} />
      </div>
    </div>
  )
}

function TeamCard({
  team,
  roster,
  leaders,
  me,
  reload,
  flash,
  showTeam,
}: {
  team: RosterTeam | null
  roster: Roster
  leaders: Roster['reps']
  me: Me
  reload: () => Promise<void>
  flash: Flash
  showTeam: (id: string) => void
}) {
  const [name, setName] = useState(team?.name ?? '')
  const [managerIds, setManagerIds] = useState<string[]>(team ? teamManagers(team) : [])
  const [goal, setGoal] = useState(String(team?.goal ?? 3000))
  const [saving, setSaving] = useState(false)

  const members = team ? roster.reps.filter((r) => r.teamId === team.id && r.active) : []
  const weekXp = members.reduce((s, r) => s + (r.weekXp || 0), 0)
  const pct = team?.goal ? Math.min(100, Math.round((weekXp / team.goal) * 100)) : 0
  const dirty = !team || name !== team.name || managerIds.join() !== teamManagers(team).join() || Number(goal) !== team.goal
  const byId = new Map(leaders.map((r) => [r.id, r]))
  const newManagers = managerIds.map((id) => byId.get(id)).filter((r) => r && r.role === 'user') as Roster['reps']
  const addable = leaders.filter((r) => !managerIds.includes(r.id))

  const save = async () => {
    if (!name.trim()) return flash('error', 'Give the team a name')
    setSaving(true)
    try {
      await saveTeam({ id: team?.id ?? null, name: name.trim(), managerIds, goal: Math.max(500, parseInt(goal, 10) || 3000) })
      flash('success', `${name.trim()} saved`)
      if (!team) {
        setName('')
        setManagerIds([])
        setGoal('3000')
      }
      await reload()
    } catch (e) {
      flash('error', e instanceof Error ? e.message : 'That didn’t save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`bg-white rounded-lg border p-4 space-y-3 ${team ? 'border-gray-200' : 'border-dashed border-gray-300'}`}>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">{team ? team.name : 'New team'}</h3>
        {team && (
          <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--company-primary)' }} onClick={() => showTeam(team.id)}>
            {members.length} {members.length === 1 ? 'rep' : 'reps'} →
          </button>
        )}
      </div>
      {team && (
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>This week</span>
            <span className="tabular-nums">
              {weekXp.toLocaleString()} / {team.goal.toLocaleString()} XP
            </span>
          </div>
          <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: 'var(--company-primary)' }} />
          </div>
        </div>
      )}
      <label className="block">
        <span className="text-xs font-semibold text-gray-500 uppercase">Name</span>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hawks" maxLength={40} />
      </label>
      <div>
        <span className="text-xs font-semibold text-gray-500 uppercase">Managers</span>
        {managerIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1">
            {managerIds.map((id) => {
              const r = byId.get(id)
              const label = r ? (r.id === me.id ? `${r.name} (you)` : r.name) : 'Former member'
              return (
                <span key={id} className="inline-flex items-center gap-1 rounded-full bg-gray-100 pl-2.5 pr-1 py-0.5 text-sm text-gray-800">
                  {label}
                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    className="w-5 h-5 rounded-full text-gray-500 hover:bg-gray-200 hover:text-gray-900"
                    onClick={() => setManagerIds((ids) => ids.filter((x) => x !== id))}
                  >
                    ×
                  </button>
                </span>
              )
            })}
          </div>
        )}
        <select
          className={`${inputClass} mt-1`}
          value=""
          onChange={(e) => e.target.value && setManagerIds((ids) => [...ids, e.target.value])}
        >
          <option value="">{managerIds.length ? '+ Add another manager' : 'No manager. Pick one…'}</option>
          {addable.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id === me.id ? `${r.name} (you)` : r.name}
            </option>
          ))}
        </select>
        {newManagers.length > 0 && (
          <span className="block mt-1 text-xs text-gray-500">
            {newManagers.map((r) => r.name).join(', ')} {newManagers.length === 1 ? 'becomes a manager and joins' : 'become managers and join'} this
            team when you save.
          </span>
        )}
      </div>
      <label className="block">
        <span className="text-xs font-semibold text-gray-500 uppercase">Weekly XP goal</span>
        <input className={inputClass} type="number" min={500} step={100} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </label>
      <button
        type="button"
        disabled={saving || !dirty}
        onClick={save}
        className="w-full py-2 rounded-md text-sm font-semibold text-white disabled:opacity-40"
        style={{ backgroundColor: 'var(--company-primary)' }}
      >
        {saving ? 'Saving…' : team ? 'Save team' : 'Make team'}
      </button>
    </div>
  )
}
