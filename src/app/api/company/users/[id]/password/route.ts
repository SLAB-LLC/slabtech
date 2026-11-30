import { createClient } from '@/utils/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { accountErrorResponse, getManagingActor, getManagingActorFromToken, setAccountPassword } from '@/utils/users/accounts'

// POST /api/company/users/[id]/password { password } - An owner (or SLAB admin) sets a new password for a rep who forgot theirs.
// The website signs in with its cookie; the mobile app's Owner view sends its access token as a bearer token.
// Same rules as every other account change: src/utils/users/accounts.ts
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const authorization = request.headers.get('authorization')
    const actor = authorization
      ? await getManagingActorFromToken(authorization)
      : await getManagingActor(await createClient())
    const { password } = await request.json().catch(() => ({}))
    await setAccountPassword(actor, id, password, authorization ? 'app' : 'web')
    return NextResponse.json({ success: true })
  } catch (error) {
    const { body, status } = accountErrorResponse(error)
    return NextResponse.json(body, { status })
  }
}
