'use client'

import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import Link from 'next/link'
import { CreateAccountModal } from '@/components/users/AccountControls'
import { ResetPasswordModal } from '@/components/users/ResetPasswordModal'
import { canResetPassword } from '@/utils/users/roles'
import { daysSince, isOwnerRole, lastSeen, manageRep, roleName, type Roster, type RosterRep } from './ownerApi'
import type { Flash, Me } from './OwnerConsole'

type SortKey = 'name' | 'team' | 'weekXp' | 'totalXp' | 'streak' | 'lessons' | 'lastActive'
type Status = 'all' | 'on' | 'off' | 'quiet'

const selectClass =
  'border border-gray-300 rounded-md px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-success-gold disabled:bg-gray-50 disabled:text-gray-400'

const first = (name: string) => String(name || '').split(/[\s@]/)[0]

interface Props {
  slug: string
  me: Me
  owner: boolean
  companyId: string
  roster: Roster
  setRoster: Dispatch<SetStateAction<Roster | null>>
  reload: () => Promise<void>
  flash: Flash
  teamFilter: string
  setTeamFilter: (id: string) => void
}

export function RosterTab({ slug, me, owner, companyId, roster, setRoster, reload, flash, teamFilter, setTeamFilter }: Props) {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<Status>('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [levelFilter, setLevelFilter] = useState('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'weekXp', dir: -1 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkTeam, setBulkTeam] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState<RosterRep | null>(null)
  const [creating, setCreating] = useState(false)

  const teamName = (id: string | null) => roster.teams.find((t) => t.id === id)?.name ?? 'No team'
  const seasonOn = roster.reps.some((r) => r.seasonStart)
  const activeCount = roster.reps.filter((r) => r.active).length

  // What this account may change on a row (the database checks the same)
  const canEdit = (r: RosterRep) => owner && r.role !== 'super_admin' && (me.role === 'super_admin' || r.id !== me.id)
  const canToggle = (r: RosterRep) => canEdit(r) && r.id !== me.id
  const canLevel = (r: RosterRep) => (owner ? r.role !== 'super_admin' : r.id !== me.id)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = roster.reps.filter((r) => {
      if (needle && !`${r.name} ${r.email}`.toLowerCase().includes(needle)) return false
      if (status === 'on' && !r.active) return false
      if (status === 'off' && r.active) return false
      if (status === 'quiet') {
        const d = daysSince(r.lastActive)
        if (!r.active || (d !== null && d < 3)) return false
      }
      if (teamFilter === 'none' && r.teamId) return false
      if (teamFilter !== 'all' && teamFilter !== 'none' && r.teamId !== teamFilter) return false
      if (roleFilter !== 'all') {
        const role = isOwnerRole(r.role) ? 'owner' : r.role
        if (role !== roleFilter) return false
      }
      if (levelFilter !== 'all' && r.level !== levelFilter) return false
      return true
    })
    const val = (r: RosterRep): string | number => {
      switch (sort.key) {
        case 'name': return r.name.toLowerCase()
        case 'team': return teamName(r.teamId).toLowerCase()
        case 'lastActive': return r.lastActive ? new Date(r.lastActive).getTime() : 0
        default: return r[sort.key] ?? 0
      }
    }
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, q, status, teamFilter, roleFilter, levelFilter, sort])

  const quiet = roster.reps.filter((r) => r.active && (daysSince(r.lastActive) ?? 99) >= 3).length
  const weekActive = roster.reps.filter((r) => r.active && (daysSince(r.lastActive) ?? 99) < 7).length

  const patchLocal = (id: string, patch: Partial<RosterRep>) =>
    setRoster((cur) => cur && { ...cur, reps: cur.reps.map((r) => (r.id === id ? { ...r, ...patch } : r)) })

  /** One change on one rep, shown right away and undone if the server says no */
  const change = async (r: RosterRep, patch: Partial<RosterRep>, call: Parameters<typeof manageRep>[0], done: string) => {
    patchLocal(r.id, patch)
    try {
      await manageRep(call)
      flash('success', done)
      if (call.role) await reload()
    } catch (e) {
      flash('error', e instanceof Error ? e.message : 'That didn’t save')
      await reload()
    }
  }

  const toggleActive = (r: RosterRep) => {
    if (r.active) {
      if (!window.confirm(`Turn off ${r.name}? They can't sign in until you turn them back on, and their seat frees up.`)) return
      change(r, { active: false }, { id: r.id, active: false }, `${r.name} is turned off. Their seat is free.`)
    } else {
      if (roster.seats && activeCount >= roster.seats) {
        flash('error', `All ${roster.seats} seats are in use. Turn someone off or add seats first.`)
        return
      }
      change(r, { active: true }, { id: r.id, active: true }, `${r.name} is back on`)
    }
  }

  // ---- selection and bulk changes ----
  const selectable = rows.filter((r) => canEdit(r))
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id))
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)))
  const toggleOne = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const bulk = async (label: string, make: (r: RosterRep) => Parameters<typeof manageRep>[0] | null) => {
    const targets = roster.reps.filter((r) => selected.has(r.id))
    const calls = targets.map(make).filter((c): c is Parameters<typeof manageRep>[0] => !!c)
    if (!calls.length) return
    setBusy(true)
    let ok = 0
    const errors: string[] = []
    // A few at a time so a big team doesn't flood the database
    for (let i = 0; i < calls.length; i += 5) {
      const results = await Promise.allSettled(calls.slice(i, i + 5).map((c) => manageRep(c)))
      results.forEach((res) => {
        if (res.status === 'fulfilled') ok++
        else errors.push(res.reason instanceof Error ? res.reason.message : 'failed')
      })
    }
    await reload()
    setBusy(false)
    setSelected(new Set())
    if (errors.length) flash('error', `${label}: ${ok} done, ${errors.length} didn't save (${errors[0]})`)
    else flash('success', `${label}: ${ok} ${ok === 1 ? 'rep' : 'reps'} updated`)
  }

  const bulkOff = () => {
    const n = roster.reps.filter((r) => selected.has(r.id) && r.active && r.id !== me.id).length
    if (!n || !window.confirm(`Turn off ${n} ${n === 1 ? 'rep' : 'reps'}? They can't sign in until you turn them back on.`)) return
    bulk('Turned off', (r) => (r.active && r.id !== me.id ? { id: r.id, active: false } : null))
  }
  const bulkOn = () => {
    const n = roster.reps.filter((r) => selected.has(r.id) && !r.active).length
    if (roster.seats && activeCount + n > roster.seats) {
      flash('error', `That needs ${n} seats and only ${Math.max(0, roster.seats - activeCount)} are free.`)
      return
    }
    bulk('Turned on', (r) => (!r.active ? { id: r.id, active: true } : null))
  }

  const exportCsv = () => {
    const head = ['Name', 'Email', 'Role', 'Level', 'Team', 'On', 'XP this week', 'Total XP', 'Streak', 'Lessons', 'Vault minutes', 'Last active', ...(seasonOn ? ['Summer start'] : [])]
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = rows.map((r) =>
      [r.name, r.email, roleName(r.role), r.level === 'vet' ? 'Vet' : 'Rookie', teamName(r.teamId), r.active ? 'Yes' : 'No', r.weekXp, r.totalXp, r.streak, r.lessons, r.vaultMinutes, r.lastActive ? new Date(r.lastActive).toLocaleDateString() : '', ...(seasonOn ? [r.seasonStart ?? ''] : [])]
        .map(cell)
        .join(',')
    )
    const blob = new Blob([[head.map(cell).join(','), ...lines].join('\n')], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `roster-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const th = (key: SortKey | null, label: string, right = false) => (
    <th className={`px-3 py-2 text-xs font-semibold text-gray-500 uppercase whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>
      {key ? (
        <button
          type="button"
          className="uppercase hover:text-gray-800"
          onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : key === 'name' || key === 'team' ? 1 : -1 }))}
        >
          {label}
          {sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
        </button>
      ) : (
        label
      )}
    </th>
  )

  return (
    <div className="space-y-4">
      {/* At a glance */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label={owner ? 'Reps on' : 'Reps on your team'} value={roster.seats && owner ? `${activeCount} / ${roster.seats}` : String(activeCount)} />
        <Stat label="Active this week" value={String(weekActive)} />
        <Stat label="XP this week" value={roster.reps.reduce((s, r) => s + (r.weekXp || 0), 0).toLocaleString()} />
        <Stat
          label="Quiet 3+ days"
          value={String(quiet)}
          warn={quiet > 0}
          onClick={quiet ? () => setStatus(status === 'quiet' ? 'all' : 'quiet') : undefined}
        />
      </div>

      {/* Search and filters */}
      <div className="bg-white rounded-lg border border-gray-200 p-3 flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or email"
          className="border border-gray-300 rounded-md px-3 py-1.5 text-sm w-60 focus:outline-none focus:ring-2 focus:ring-success-gold"
        />
        <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="all">Everyone</option>
          <option value="on">On</option>
          <option value="off">Turned off</option>
          <option value="quiet">Quiet 3+ days</option>
        </select>
        {roster.teams.length > 0 && (
          <select className={selectClass} value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
            <option value="all">All teams</option>
            {roster.teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
            <option value="none">No team</option>
          </select>
        )}
        <select className={selectClass} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="all">All roles</option>
          <option value="user">Reps</option>
          <option value="manager">Managers</option>
          <option value="owner">Owners</option>
        </select>
        <select className={selectClass} value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
          <option value="all">Rookies and vets</option>
          <option value="rookie">Rookies</option>
          <option value="vet">Vets</option>
        </select>
        <span className="text-sm text-gray-500 ml-1">{rows.length} shown</span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={exportCsv} className="px-3 py-1.5 text-sm rounded-md border border-gray-300 hover:bg-gray-50">
            Export CSV
          </button>
          {owner && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="px-3 py-1.5 text-sm rounded-md font-semibold text-white hover:opacity-90"
              style={{ backgroundColor: 'var(--company-primary)' }}
            >
              + Add rep
            </button>
          )}
        </div>
      </div>

      {/* Bulk actions */}
      {owner && selected.size > 0 && (
        <div className="sticky top-2 z-10 bg-gray-900 text-white rounded-lg px-4 py-2.5 flex flex-wrap items-center gap-2 shadow-lg">
          <span className="text-sm font-semibold mr-2">{selected.size} selected</span>
          {roster.teams.length > 0 && (
            <>
              <select
                className="border border-gray-600 bg-gray-800 rounded-md px-2 py-1 text-sm"
                value={bulkTeam}
                onChange={(e) => setBulkTeam(e.target.value)}
                disabled={busy}
              >
                <option value="">Move to team…</option>
                {roster.teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
                <option value="none">No team</option>
              </select>
              <BulkButton
                disabled={busy || !bulkTeam}
                onClick={() =>
                  bulk(bulkTeam === 'none' ? 'Taken off their team' : `Moved to ${teamName(bulkTeam)}`, (r) => ({
                    id: r.id,
                    teamId: bulkTeam === 'none' ? null : bulkTeam,
                  }))
                }
              >
                Move
              </BulkButton>
            </>
          )}
          <BulkButton disabled={busy} onClick={() => bulk('Made vets', (r) => (r.level !== 'vet' ? { id: r.id, level: 'vet' } : null))}>
            Make vet
          </BulkButton>
          <BulkButton disabled={busy} onClick={() => bulk('Made rookies', (r) => (r.level !== 'rookie' ? { id: r.id, level: 'rookie' } : null))}>
            Make rookie
          </BulkButton>
          <BulkButton disabled={busy} onClick={bulkOn}>Turn on</BulkButton>
          <BulkButton disabled={busy} onClick={bulkOff}>Turn off</BulkButton>
          <button type="button" className="ml-auto text-sm text-gray-300 hover:text-white" onClick={() => setSelected(new Set())}>
            {busy ? 'Saving…' : 'Clear'}
          </button>
        </div>
      )}

      {/* The roster */}
      {/* Capped to the screen height so the side-to-side scrollbar is always in view, with the
          header pinned on top and the On / Reset password column pinned on the right. */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-auto max-h-[calc(100vh-14rem)] min-h-[320px] [scrollbar-width:auto] [scrollbar-color:#9ca3af_#f3f4f6]">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200 sticky top-0 z-20 shadow-[0_1px_0_#e5e7eb]">
            <tr>
              {owner && (
                <th className="px-3 py-2 w-8">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
                </th>
              )}
              {th('name', 'Rep')}
              <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Role</th>
              <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Level</th>
              {th('team', 'Team')}
              {th('weekXp', 'Week XP', true)}
              {th('totalXp', 'Total XP', true)}
              {th('streak', 'Streak', true)}
              {th('lessons', 'Lessons', true)}
              {th('lastActive', 'Last active')}
              {seasonOn && <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase whitespace-nowrap">Summer start</th>}
              <th className="sticky right-0 z-10 bg-gray-50 px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase whitespace-nowrap shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.2)]">
                {owner ? 'On · Actions' : ''}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={13} className="px-3 py-10 text-center text-gray-500">
                  Nobody matches those filters.
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const d = daysSince(r.lastActive)
              const self = r.id === me.id
              return (
                <tr key={r.id} className={`group hover:bg-gray-50 ${r.active ? '' : 'opacity-60'}`}>
                  {owner && (
                    <td className="px-3 py-2">
                      {canEdit(r) && <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleOne(r.id)} aria-label={`Select ${r.name}`} />}
                    </td>
                  )}
                  <td className="px-3 py-2 min-w-[180px]">
                    <div className="font-medium text-gray-900">
                      {owner ? (
                        <Link href={`/c/${slug}/users/${r.id}`} className="hover:underline" title="Quiz progress and details">
                          {r.name}
                        </Link>
                      ) : (
                        r.name
                      )}
                      {self && <span className="ml-1 text-xs text-gray-400">(you)</span>}
                    </div>
                    {r.name !== r.email && <div className="text-xs text-gray-500">{r.email}</div>}
                  </td>
                  <td className="px-3 py-2">
                    {canEdit(r) && !self ? (
                      <select
                        className={selectClass}
                        value={isOwnerRole(r.role) ? 'company_admin' : r.role}
                        onChange={(e) => {
                          const role = e.target.value
                          if (role === 'company_admin' && !window.confirm(`Make ${r.name} an owner? Owners can manage everyone in the company.`)) return
                          change(r, { role }, { id: r.id, role }, `${first(r.name)} is now ${role === 'company_admin' ? 'an owner' : `a ${roleName(role).toLowerCase()}`}`)
                        }}
                      >
                        <option value="user">Rep</option>
                        <option value="manager">Manager</option>
                        <option value="company_admin">Owner</option>
                      </select>
                    ) : (
                      <span className="text-gray-700">{roleName(r.role)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="inline-flex rounded-md border border-gray-300 overflow-hidden">
                      {(['rookie', 'vet'] as const).map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          disabled={!canLevel(r) || r.level === lv}
                          onClick={() => change(r, { level: lv }, { id: r.id, level: lv }, `${first(r.name)} is now a ${lv === 'vet' ? 'Vet' : 'Rookie'}`)}
                          className={`px-2.5 py-1 text-xs font-semibold ${r.level === lv ? 'text-white' : 'text-gray-500 bg-white hover:bg-gray-50 disabled:hover:bg-white'}`}
                          style={r.level === lv ? { backgroundColor: 'var(--company-primary)' } : undefined}
                        >
                          {lv === 'vet' ? 'Vet' : 'Rookie'}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {owner && canEdit(r) ? (
                      <select
                        className={selectClass}
                        value={r.teamId ?? ''}
                        onChange={(e) => {
                          const teamId = e.target.value || null
                          change(r, { teamId }, { id: r.id, teamId }, teamId ? `${first(r.name)} moved to ${teamName(teamId)}` : `${first(r.name)} is off their team`)
                        }}
                      >
                        <option value="">No team</option>
                        {roster.teams.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-gray-700">{teamName(r.teamId)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.weekXp.toLocaleString()}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.totalXp.toLocaleString()}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.streak ? `🔥 ${r.streak}` : '0'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.lessons}</td>
                  <td className={`px-3 py-2 whitespace-nowrap ${r.active && (d === null || d >= 3) ? 'text-orange-600 font-medium' : 'text-gray-600'}`}>
                    {r.active && d === null ? 'Hasn’t opened the app' : lastSeen(r.lastActive)}
                  </td>
                  {seasonOn && (
                    <td className="px-3 py-2 whitespace-nowrap text-gray-600">
                      {r.seasonStart ? new Date(`${r.seasonStart}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : r.level === 'rookie' ? '—' : ''}
                    </td>
                  )}
                  <td className="sticky right-0 z-10 bg-white group-hover:bg-gray-50 px-3 py-2 whitespace-nowrap shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.2)]">
                    <div className="flex items-center gap-3">
                      {owner && (
                        <Switch on={r.active} disabled={!canToggle(r)} onClick={() => toggleActive(r)} label={`${r.active ? 'Turn off' : 'Turn on'} ${r.name}`} />
                      )}
                      {owner && !self && canResetPassword(me.role, r.role) && (
                        <button type="button" onClick={() => setResetting(r)} className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline">
                          Reset password
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!owner && <p className="text-xs text-gray-500">Managers set rookie or vet for reps on their teams. Your owner handles teams, roles and seats.</p>}

      {resetting && (
        <ResetPasswordModal userId={resetting.id} name={resetting.name} email={resetting.email} onClose={() => setResetting(null)} />
      )}
      {creating && (
        <CreateAccountModal
          actorRole={me.role}
          companyId={companyId}
          seatsNote={roster.seats ? `${activeCount} / ${roster.seats} seats in use` : null}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            flash('success', 'Account made. Send them their email and password.')
            reload()
          }}
        />
      )}
    </div>
  )
}

function Stat({ label, value, warn, onClick }: { label: string; value: string; warn?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left bg-white rounded-lg border p-3 ${warn ? 'border-orange-200' : 'border-gray-200'} ${onClick ? 'hover:bg-gray-50' : ''}`}
    >
      <div className="text-xs text-gray-500 uppercase font-semibold">{label}</div>
      <div className={`text-2xl font-bold tabular-nums ${warn ? 'text-orange-600' : 'text-gray-900'}`}>{value}</div>
    </Tag>
  )
}

function Switch({ on, disabled, onClick, label }: { on: boolean; disabled?: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-40 ${on ? 'bg-green-500' : 'bg-gray-300'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  )
}

function BulkButton({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="px-3 py-1 text-sm rounded-md bg-white/10 hover:bg-white/20 disabled:opacity-40 disabled:hover:bg-white/10"
    >
      {children}
    </button>
  )
}
