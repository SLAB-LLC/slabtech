import Link from 'next/link'
import type { ReactNode } from 'react'

/** Black and orange page frame for the solo pages (/join, /pro) */
export default function SoloShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="min-h-screen bg-[#0b0b0d] text-white" style={{ fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 16 }}>
      <header className="border-b-4 border-[#F4711E] px-5 py-4">
        <div className={`mx-auto flex items-center justify-between ${wide ? 'max-w-5xl' : 'max-w-md'}`}>
          <Link href="/" className="text-2xl font-black tracking-tight text-white">
            SLAB
          </Link>
          <nav className="flex gap-5 text-sm font-semibold">
            <Link href="/pro" className="text-white hover:text-[#F4711E]">
              Plans
            </Link>
            <Link href="/join" className="text-[#F4711E] hover:text-white">
              Join free
            </Link>
          </nav>
        </div>
      </header>
      <div className={`mx-auto px-5 py-10 ${wide ? 'max-w-5xl' : 'max-w-md'}`}>{children}</div>
    </main>
  )
}
