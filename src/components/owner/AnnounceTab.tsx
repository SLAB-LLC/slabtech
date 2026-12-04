'use client'

import { useEffect, useState } from 'react'
import { notify, sentList, teamManagers, type Roster, type SentAnnouncement } from './ownerApi'
import type { Flash, Me } from './OwnerConsole'

const inputClass =
  'border border-gray-300 rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-success-gold w-full'

interface Props {
  me: Me
  owner: boolean
  roster: Roster
  flash: Flash
}

/** Push notifications to the company, a team or one rep: the same sends as the app's Owner view and My Team */
export function AnnounceTab({ me, owner, roster, flash }: Props) {
  const myTeams = owner ? roster.teams : roster.teams.filter((t) => teamManagers(t).includes(me.id))
  const reps = roster.reps.filter((r) => r.id !== me.id && r.active)
  const [to, setTo] = useState<'all' | 'team' | 'rep'>(owner ? 'all' : 'team')
  const [teamId, setTeamId] = useState(myTeams[0]?.id ?? '')
  const [repId, setRepId] = useState(reps[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<SentAnnouncement[] | null>(null)

  useEffect(() => {
    if (!owner) return
    sentList().then(setSent).catch(() => setSent([]))
  }, [owner])

  const label = (s: SentAnnouncement) =>
    s.target_type === 'team'
      ? roster.teams.find((t) => t.id === s.target_id)?.name ?? 'A team'
      : s.target_type === 'user'
        ? roster.reps.find((r) => r.id === s.target_id)?.name ?? 'One rep'
        : 'Everyone'

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !body.trim()) return flash('error', 'Add a title and a message')
    if (to === 'team' && !teamId) return flash('error', 'Pick a team')
    if (to === 'rep' && !repId) return flash('error', 'Pick a rep')
    setSending(true)
    try {
      const r = await notify({
        title: title.trim(),
        body: body.trim(),
        to,
        ...(to === 'team' ? { teamId } : {}),
        ...(to === 'rep' ? { repId } : {}),
      })
      flash(
        'success',
        `Sent to ${r.reach} ${r.reach === 1 ? 'rep' : 'reps'}` +
          (r.sent ? `, ${r.sent} ${r.sent === 1 ? 'phone' : 'phones'} notified` : ', but nobody has notifications on yet')
      )
      setTitle('')
      setBody('')
      if (owner) sentList().then(setSent).catch(() => {})
    } catch (err) {
      flash('error', err instanceof Error ? err.message : 'That didn’t send')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <form onSubmit={send} className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
        <h3 className="font-semibold text-gray-900">Send a notification</h3>
        <p className="text-sm text-gray-600">It pops up on their phones and shows in the app.</p>
        <div className="flex flex-wrap gap-2">
          {(owner ? (['all', 'team', 'rep'] as const) : (['team', 'rep'] as const)).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTo(k)}
              className={`px-3 py-1.5 text-sm rounded-md border ${to === k ? 'text-white border-transparent' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
              style={to === k ? { backgroundColor: 'var(--company-primary)' } : undefined}
            >
              {k === 'all' ? 'Everyone' : k === 'team' ? 'A team' : 'One rep'}
            </button>
          ))}
        </div>
        {to === 'team' &&
          (myTeams.length ? (
            <select className={inputClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              {myTeams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          ) : (
            <p className="text-sm text-gray-500">{owner ? 'Make a team on the Teams tab first.' : 'You aren’t managing a team yet.'}</p>
          ))}
        {to === 'rep' && (
          <select className={inputClass} value={repId} onChange={(e) => setRepId(e.target.value)}>
            {reps.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        )}
        <label className="block">
          <span className="text-xs font-semibold text-gray-500 uppercase">Title</span>
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Blitz Saturday" />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-gray-500 uppercase">Message</span>
          <textarea
            className={inputClass}
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={240}
            placeholder="Meet at the office 8:30. Breakfast is on us."
          />
          <span className="block text-right text-xs text-gray-400">{body.length} / 240</span>
        </label>
        <button
          type="submit"
          disabled={sending}
          className="w-full py-2 rounded-md text-sm font-semibold text-white disabled:opacity-40"
          style={{ backgroundColor: 'var(--company-primary)' }}
        >
          {sending ? 'Sending…' : 'Send now'}
        </button>
      </form>

      {owner && (
        <div className="bg-white rounded-lg border border-gray-200">
          <div className="px-4 py-3 border-b border-gray-200">
            <h3 className="font-semibold text-gray-900">Recently sent</h3>
          </div>
          {sent === null ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">Loading…</p>
          ) : sent.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">Nothing sent yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {sent.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium text-gray-900">{s.title}</span>
                    <span className="text-xs text-gray-400 whitespace-nowrap">
                      {new Date(s.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600">{s.body}</p>
                  <p className="text-xs text-gray-400 mt-0.5">To {label(s)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
