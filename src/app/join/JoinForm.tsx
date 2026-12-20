'use client'

import Link from 'next/link'
import { useState } from 'react'
import { WEAK_PASSWORD_MESSAGE, looksTooCommon } from '@/utils/auth/weak-password'

/** Free sign-up as a Rookie ID that prints itself while the rep types (CRT look, see components/solo/crt.css). */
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
    if (looksTooCommon(password)) return setError(WEAK_PASSWORD_MESSAGE)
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
      <>
        <svg width="120" height="84" viewBox="0 0 30 21" shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block', margin: '20px auto 4px', filter: 'drop-shadow(0 0 4px #F4711E)' }}>
          <rect x="1" y="1" width="28" height="19" fill="none" stroke="#ff8a2a" strokeWidth="1.4" />
          <polyline points="1,1 15,12 29,1" fill="none" stroke="#ff8a2a" strokeWidth="1.4" />
        </svg>
        <h1 className="crt-h">CHECK YOUR EMAIL</h1>
        <div className="crt-box" style={{ padding: 14 }} role="status">
          <p className="crt-p" style={{ margin: 0 }}>
            &gt; TRANSMISSION SENT TO
            <br />
            <b style={{ color: '#ffd0a8', fontSize: 15, wordBreak: 'break-all' }}>{sentTo}</b>
          </p>
        </div>
        <ul className="crt-list">
          <li>Open the email from SLAB</li>
          <li>Tap CONFIRM</li>
          <li>Sign in on the SLAB app</li>
        </ul>
        <p className="crt-small">Nothing after a minute? Check spam.</p>
        <button type="button" className="crt-link" onClick={() => { setSentTo(''); setPassword('') }}>
          &gt; wrong email? start over
        </button>
      </>
    )
  }

  return (
    <form onSubmit={submit}>
      <h1 className="crt-sub" style={{ margin: '10px 0 14px', fontWeight: 400 }}>
        PRINTING YOUR ROOKIE ID...
      </h1>
      <div className="crt-id" aria-hidden="true">
        <h3>
          <span>SLAB LAB</span>
          <span>ROOKIE ID</span>
        </h3>
        <div className="row">
          <div className="av">
            <svg viewBox="0 0 32 40" shapeRendering="crispEdges">
              <circle cx="16" cy="15" r="7" fill="#0a0300" stroke="#ff8a2a" strokeWidth="1" />
              <path d="M3 40 C3 29 9 25 16 25 C23 25 29 29 29 40 Z" fill="#0a0300" stroke="#ff8a2a" strokeWidth="1" />
            </svg>
          </div>
          <div className="f">
            <span>NAME</span>
            <div className="v">{name.trim().toUpperCase() || '_'}</div>
            <span>EMAIL</span>
            <div className="v sm">{email.trim() || '_'}</div>
            <span>RANK</span>
            <div className="v">ROOKIE · 0 XP</div>
          </div>
        </div>
        <div className="bc" />
        <div className="stamp">FREE</div>
      </div>

      <div className="crt-box front">
        <label htmlFor="j-name">NAME</label>
        <input id="j-name" className="crt-in" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Jake Miller" required minLength={2} maxLength={60} />
        <label htmlFor="j-email">EMAIL</label>
        <input id="j-email" className="crt-in" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" placeholder="you@gmail.com" required />
        <label htmlFor="j-pw">PASSCODE</label>
        <input id="j-pw" className="crt-in" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="••••••••" required minLength={8} maxLength={72} />
        <div className="crt-hint">8+ CHARACTERS. NOT A COMMON ONE LIKE PASSWORD1 OR 12345678. A SHORT PHRASE WORKS BEST.</div>
      </div>

      <label className="crt-chk">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span className="bx" aria-hidden="true">
          [<b>{agreed ? 'X' : ' '}</b>]
        </span>
        <span>
          I AGREE TO THE{' '}
          <Link href="/terms" target="_blank" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>
            TERMS
          </Link>{' '}
          AND{' '}
          <Link href="/privacy" target="_blank" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>
            PRIVACY POLICY
          </Link>
        </span>
      </label>
      {error && (
        <p role="alert" className="crt-err">
          &gt; {error}
        </p>
      )}
      <button type="submit" disabled={busy} className="crt-go">
        {busy ? 'PRINTING...' : '> PRINT MY ID_'}
      </button>
      <p className="crt-small">Your company already uses SLAB? Ask your manager for an invite instead.</p>
      <Link href="/login" className="crt-link">
        &gt; already enlisted? log on
      </Link>
    </form>
  )
}
