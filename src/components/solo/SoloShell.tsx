import Link from 'next/link'
import type { ReactNode } from 'react'
import { Courier_Prime, Press_Start_2P } from 'next/font/google'
import './crt.css'

const mono = Courier_Prime({ weight: ['400', '700'], subsets: ['latin'], variable: '--crt-mono' })
const pixel = Press_Start_2P({ weight: '400', subsets: ['latin'], variable: '--crt-pixel' })

/**
 * Amber CRT frame for the solo pages (/join, /join/confirm, /pro): the same terminal look as the login
 * (public/app-login.html). Styles live in ./crt.css. `foot` is the two small status words at the bottom.
 */
export default function SoloShell({
  children,
  wide = false,
  sub,
  foot = ['NO CARD NEEDED', 'DOORS ONLINE'],
}: {
  children: ReactNode
  wide?: boolean
  sub?: string
  foot?: [string, string]
}) {
  return (
    <main className={`crt ${mono.variable} ${pixel.variable}`}>
      <div className={`crt-col${wide ? ' wide' : ''}`}>
        <Link href="/" className="crt-back">
          &lt; SLABTRAINING.COM
        </Link>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="crt-logo" src="/solo/logo-crt.webp" alt="SLAB" width={110} height={84} />
        {sub && <div className="crt-sub">{sub}</div>}
        {children}
        <div className="crt-foot">
          <span>{foot[0]}</span>
          <span>{foot[1]}</span>
        </div>
        <div className="crt-legal">
          © {new Date().getFullYear()} SLAB TRAINING · <Link href="/privacy">PRIVACY</Link> · <Link href="/terms">TERMS</Link> ·{' '}
          <Link href="/pro">PLANS</Link>
        </div>
      </div>
    </main>
  )
}
