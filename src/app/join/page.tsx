import type { Metadata } from 'next'
import SoloShell from '@/components/solo/SoloShell'
import JoinForm from './JoinForm'

export const metadata: Metadata = {
  title: 'Join SLAB free',
  description: 'Make a free SLAB account and train on real doors from top door-to-door reps.',
}

export default function JoinPage() {
  return (
    <SoloShell>
      <h1 className="text-4xl font-black leading-tight">Join SLAB free</h1>
      <p className="mt-3 text-[#c9c9c9]">
        Train on real doors from top reps. No company needed, no card needed.
      </p>
      <JoinForm />
    </SoloShell>
  )
}
