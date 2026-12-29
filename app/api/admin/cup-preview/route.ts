import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { scoreBoard } from '@/lib/scoreboard';

export async function GET(request: NextRequest) {
  const admin = await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  try {
    const { data: squads, error } = await supabaseAdmin().from('squads').select('id').eq('league_id', admin.leagueId);
    if (error) throw error;
    const ids = new Set((squads || []).map(s => s.id));
    const standings = await scoreBoard('season');
    const managers = standings.rows.filter(row => ids.has(row.id)).map(row => ({ id: row.id, name: row.manager, team: row.team }));
    if (managers.length < 2) return NextResponse.json({ error: 'At least two managers are needed.' }, { status: 400 });
    return NextResponse.json({ managers }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load league standings.' }, { status: 500 });
  }
}
