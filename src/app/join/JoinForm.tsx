'use client'

import Link from 'next/link'
import { useState } from 'react'

const input =
  'mt-1 w-full rounded-md border border-[#3a3a3d] bg-[#18181a] px-3 py-3 text-base text-white outline-none focus:border-[#F4711E]'

export default function JoinForm() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError('')
    if (!agreed) return setError('Agree to the terms to continue')
    setBusy(true)
    try {
      const res = await fetch('/api/solo/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName: name }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error || 'Something went wrong. Try again.')
      else setSentTo(email.trim())
    } catch {
      setError('No connection. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (sentTo) {
    return (
      <div className="mt-8 rounded-lg border border-[#F4711E] bg-[#18181a] p-6">
        <h2 className="text-2xl font-black">Check your email</h2>
        <p className="mt-2 text-[#c9c9c9]">
          We sent a link to <b className="text-white">{sentTo}</b>. Tap it to confirm, then sign in on the SLAB app.
        </p>
        <p className="mt-4 text-sm text-[#9a9a9a]">Nothing after a minute? Check spam.</p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-4">
      <label className="block text-sm font-semibold">
        Your name
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={60} />
      </label>
      <label className="block text-sm font-semibold">
        Email
        <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <label className="block text-sm font-semibold">
        Password
        <input className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} maxLength={72} />
        <span className="mt-1 block text-xs font-normal text-[#9a9a9a]">At least 8 characters</span>
      </label>
      <label className="flex items-start gap-3 text-sm text-[#c9c9c9]">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5 accent-[#F4711E]" />
        <span>
          I agree to the{' '}
          <Link href="/terms" className="text-[#F4711E] underline" target="_blank">
            Terms
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="text-[#F4711E] underline" target="_blank">
            Privacy Policy
          </Link>
        </span>
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-[#3a1410] px-3 py-2 text-sm text-[#ffb4a6]">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-md bg-[#F4711E] px-4 py-3 text-base font-black text-black hover:bg-[#ff8a3d] disabled:opacity-60"
      >
        {busy ? 'Creating your account…' : 'Create free account'}
      </button>
      <p className="text-center text-sm text-[#9a9a9a]">
        Your company already uses SLAB? Ask your manager for an invite instead.
      </p>
    </form>
  )
}
