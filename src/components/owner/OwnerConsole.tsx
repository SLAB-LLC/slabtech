'use client'

import { useCallback, useEffect, useState } from 'react'
import { loadRoster, type Roster } from './ownerApi'
import { RosterTab } from './RosterTab'
import { TeamsTab } from './TeamsTab'
import { InvitesTab } from './InvitesTab'
import { AnnounceTab } from './AnnounceTab'
import { TrainingTab } from './TrainingTab'

export interface Me {
  id: string
  role: string
  name: string
}

export type Flash = (type: 'success' | 'error', text: string) => void

type Tab = 'roster' | 'teams' | 'invites' | 'announce' | 'training'

export function OwnerConsole({ slug, me, company }: { slug: string; me: Me; company: { id: string; name: string } }) {
  const owner = me.role === 'company_admin' || me.role === 'super_admin'
  const [roster, setRoster] = useState<Roster | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('roster')
  const [teamFilter, setTeamFilter] = useState<string>('all')
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const reload = useCallback(async () => {
    try {
      setRoster(await loadRoster())
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load your team')
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const flash: Flash = useCallback((type, text) => {
    setMessage({ type, text })
    window.setTimeout(() => setMessage((m) => (m?.text === text ? null : m)), type === 'error' ? 6000 : 3500)
  }, [])

  const tabs: { id: Tab; label: string }[] = owner
    ? [
        { id: 'roster', label: 'Roster' },
        { id: 'teams', label: 'Teams' },
        { id: 'invites', label: `Add reps${roster?.invites.length ? ` (${roster.invites.length} invited)` : ''}` },
        { id: 'announce', label: 'Announcements' },
        { id: 'training', label: 'Training rules' },
      ]
    : [
        { id: 'roster', label: 'My team' },
        { id: 'announce', label: 'Message my team' },
      ]

  const active = roster?.reps.filter((r) => r.active).length ?? 0

  return (
    <div className="space-y-5 text-gray-900">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: 'var(--company-primary)' }}>
            {owner ? 'Owner view' : 'My team'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {company.name}
            {roster && owner && (
              <> · {roster.seats ? `${active} of ${roster.seats} seats in use` : `${active} active reps`}</>
            )}
            {' · '}Changes here show up in the app right away.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-gray-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-semibold -mb-px border-b-2 transition-colors ${
              tab === t.id ? '' : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
            style={tab === t.id ? { borderColor: 'var(--company-primary)', color: 'var(--company-primary)' } : undefined}
          >
            {t.label}
          </button>
        ))}
      </div>

      {message && (
        <div
          className={`p-3 rounded-lg border text-sm ${
            message.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {message.text}
        </div>
      )}

      {loadError && (
        <div className="p-4 rounded-lg border bg-red-50 border-red-200 text-red-800 text-sm">
          {loadError}{' '}
          <button type="button" className="underline font-medium" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {!roster && !loadError && (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-success-gold"></div>
        </div>
      )}

      {roster && tab === 'roster' && (
        <RosterTab
          slug={slug}
          me={me}
          owner={owner}
          companyId={company.id}
          roster={roster}
          setRoster={setRoster}
          reload={reload}
          flash={flash}
          teamFilter={teamFilter}
          setTeamFilter={setTeamFilter}
        />
      )}
      {roster && tab === 'teams' && owner && (
        <TeamsTab
          me={me}
          roster={roster}
          reload={reload}
          flash={flash}
          showTeam={(id) => {
            setTeamFilter(id)
            setTab('roster')
          }}
        />
      )}
      {roster && tab === 'invites' && owner && (
        <InvitesTab me={me} companyId={company.id} companyName={company.name} roster={roster} reload={reload} flash={flash} />
      )}
      {roster && tab === 'announce' && <AnnounceTab me={me} owner={owner} roster={roster} flash={flash} />}
      {tab === 'training' && owner && <TrainingTab companyId={company.id} flash={flash} />}
    </div>
  )
}
