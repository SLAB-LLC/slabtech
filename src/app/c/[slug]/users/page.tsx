'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { OwnerConsole } from '@/components/owner/OwnerConsole'
import { AccountsTable } from '@/components/owner/AccountsTable'

/**
 * The company's Owner view on the website: the same roster, teams, invites, announcements and training rules
 * as the app's Owner view, laid out for a computer. Owners (and SLAB admins on their own company) get all of
 * it; managers get My Team (their team's reps, levels and messages). The tools act on the signed-in account's
 * own company, so a SLAB admin looking at another company gets the plain accounts list instead.
 */
export default function CompanyUsersPage() {
  const params = useParams()
  const slug = params?.slug as string
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'console'; me: { id: string; role: string; name: string }; company: { id: string; name: string } }
    | { kind: 'accounts' }
    | { kind: 'denied' }
  >({ kind: 'loading' })

  useEffect(() => {
    const supabase = createClient()
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return setState({ kind: 'denied' })
      const [{ data: me }, { data: company }] = await Promise.all([
        supabase.from('user_profiles').select('role, company_id, display_name, email').eq('id', user.id).single(),
        supabase.from('companies').select('id, name').eq('slug', slug).single(),
      ])
      if (!me || !company) return setState({ kind: 'denied' })
      const runsTeams = ['company_admin', 'super_admin', 'manager'].includes(me.role)
      if (runsTeams && me.company_id === company.id) {
        setState({
          kind: 'console',
          me: { id: user.id, role: me.role, name: me.display_name || me.email || '' },
          company: { id: company.id, name: company.name },
        })
      } else if (me.role === 'super_admin') {
        setState({ kind: 'accounts' })
      } else {
        setState({ kind: 'denied' })
      }
    })()
  }, [slug])

  if (state.kind === 'loading') {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-success-gold"></div>
      </div>
    )
  }
  if (state.kind === 'denied') {
    return <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-600">Only owners and managers can manage the team.</div>
  }
  if (state.kind === 'accounts') {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-purple-200 bg-purple-50 p-4 text-sm text-purple-800">
          You&apos;re a SLAB admin looking at another company. Teams, invites and announcements act on your own company, so this
          page shows the plain accounts list. The company&apos;s owner sees the full Owner view here.
        </div>
        <AccountsTable slug={slug} />
      </div>
    )
  }
  return <OwnerConsole slug={slug} me={state.me} company={state.company} />
}
