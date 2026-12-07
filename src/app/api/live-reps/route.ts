import { NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/utils/supabase/service-role';

// Public, no login: how many active reps are on SLAB right now, across every company.
// Used by the homepage's live counter (public/home/index.html, next to "Knock a door").
// A rep = an active account with the rep role (role 'user') that belongs to a company.
// Only the number leaves the server, and it's cached for a minute so the page can't hammer the database.
export const revalidate = 60;

export async function GET() {
  try {
    const supabase = createServiceRoleClient();
    const { count, error } = await supabase
      .from('user_profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'user')
      .eq('is_active', true)
      .not('company_id', 'is', null);
    if (error) throw error;
    return NextResponse.json(
      { reps: count ?? 0, asOf: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } },
    );
  } catch (e) {
    console.error('live-reps:', e);
    return NextResponse.json({ reps: null }, { status: 503 });
  }
}
