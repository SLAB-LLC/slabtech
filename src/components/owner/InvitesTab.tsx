'use client'

import { useState } from 'react'
import { CreateAccountModal } from '@/components/users/AccountControls'
import { inviteRep, roleName, type Roster } from './ownerApi'
import type { Flash, Me } from './OwnerConsole'

const inputClass =
  'border border-gray-300 rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-success-gold w-full'

interface Props {
  me: Me
  companyId: string
  companyName: string
  roster: Roster
  reload: () => Promise<void>
  flash: Flash
}

export function InvitesTab({ me, companyId, companyName, roster, reload, flash }: Props) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('user')
  const [level, setLevel] = useState('rookie')
  const [teamId, setTeamId] = useState('')
  const [sending, setSending] = useState(false)
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [creating, setCreating] = useState(false)

  const teamName = (id: string | null) => roster.teams.find((t) => t.id === id)?.name ?? 'No team'
  const activeCount = roster.reps.filter((r) => r.active).length

  const invite = async (p: { email: string; role: string; level?: string; teamId: string | null }) => {
    setSending(true)
    try {
      const url = await inviteRep(p)
      setLink({ email: p.email, url })
      setCopied(false)
      await reload()
      return true
    } catch (e) {
      flash('error', e instanceof Error ? e.message : 'That didn’t work')
      return false
    } finally {
      setSending(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = email.trim()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return flash('error', 'Add their email')
    if (await invite({ email: clean, role, level, teamId: teamId || null })) setEmail('')
  }

  const message = link ? `You're invited to ${companyName} on SLAB. Set your password here: ${link.url}` : ''
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
    } catch {
      flash('error', 'Couldn’t copy. Select the text and copy it yourself.')
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={submit} className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
          <h3 className="font-semibold text-gray-900">Send an invite link</h3>
          <p className="text-sm text-gray-600">
            You get a link to text or email them. They pick their own password. It works for 7 days.
          </p>
          <label className="block">
            <span className="text-xs font-semibold text-gray-500 uppercase">Email</span>
            <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jordan@company.com" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-xs font-semibold text-gray-500 uppercase">Role</span>
              <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="user">Rep</option>
                <option value="manager">Manager</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-500 uppercase">Level</span>
              <select className={inputClass} value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="rookie">Rookie</option>
                <option value="vet">Vet</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-500 uppercase">Team</span>
              <select className={inputClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                <option value="">No team</option>
                {roster.teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={sending}
            className="w-full py-2 rounded-md text-sm font-semibold text-white disabled:opacity-40"
            style={{ backgroundColor: 'var(--company-primary)' }}
          >
            {sending ? 'Making link…' : 'Make invite link'}
          </button>
          {link && (
            <div className="rounded-md border border-green-200 bg-green-50 p-3 space-y-2">
              <p className="text-sm text-green-800 font-medium">Invite ready for {link.email}. Send them this:</p>
              <textarea readOnly value={message} rows={3} className="w-full text-xs font-mono border border-green-200 rounded p-2 bg-white" onFocus={(e) => e.target.select()} />
              <button type="button" onClick={copy} className="px-3 py-1.5 text-sm rounded-md border border-green-300 bg-white hover:bg-green-100">
                {copied ? 'Copied' : 'Copy message'}
              </button>
            </div>
          )}
        </form>

        <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
          <h3 className="font-semibold text-gray-900">Make the login yourself</h3>
          <p className="text-sm text-gray-600">
            Set their email and password now and hand it to them. Good for a new rep standing next to you.
          </p>
          <p className="text-sm text-gray-500">
            {roster.seats ? `${activeCount} of ${roster.seats} seats in use.` : `${activeCount} active reps.`}
          </p>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="w-full py-2 rounded-md text-sm font-semibold border border-gray-300 hover:bg-gray-50"
          >
            Make a login
          </button>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-gray-200">
        <div className="px-4 py-3 border-b border-gray-200">
          <h3 className="font-semibold text-gray-900">Waiting to join ({roster.invites.length})</h3>
        </div>
        {roster.invites.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-500 text-center">No open invites.</p>
        ) : (
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Email</th>
                <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Role</th>
                <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Level</th>
                <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Team</th>
                <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Link works until</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {roster.invites.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2 text-gray-900">{i.email}</td>
                  <td className="px-4 py-2 text-gray-600">{roleName(i.role)}</td>
                  <td className="px-4 py-2 text-gray-600">{i.level === 'vet' ? 'Vet' : 'Rookie'}</td>
                  <td className="px-4 py-2 text-gray-600">{teamName(i.teamId)}</td>
                  <td className="px-4 py-2 text-gray-600">{new Date(i.expiresAt).toLocaleDateString()}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => invite({ email: i.email, role: i.role === 'manager' ? 'manager' : 'user', level: i.level === 'vet' ? 'vet' : 'rookie', teamId: i.teamId })}
                      className="text-xs font-medium hover:underline disabled:opacity-40"
                      style={{ color: 'var(--company-primary)' }}
                    >
                      New link
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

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
