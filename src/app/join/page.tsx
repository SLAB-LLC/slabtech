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
      <JoinForm />
    </SoloShell>
  )
}
