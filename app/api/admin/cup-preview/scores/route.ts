import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { loadCustomScoreStats } from '@/lib/custom-score-stats';
import { calculateCupPreviewScores } from '@/lib/cup-preview-scores';

export async function GET(request:NextRequest) {
  const admin = await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'}, {status:403});
  try {
    const db = supabaseAdmin();
    const {data:squads,error:squadError} = await db.from('squads').select('id').eq('league_id',admin.leagueId);
    if (squadError) throw squadError;
    const ids = (squads||[]).map(s=>s.id);
    if (!ids.length) return NextResponse.json({scores:{},recordedWeeks:[]});
    const [{data:memberships,error:membershipError}, fixturesResponse, bootstrapResponse] = await Promise.all([
      db.from('squad_players').select('squad_id,fpl_id,acquired_at,released_at').in('squad_id',ids),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
    ]);
    if (membershipError || !fixturesResponse.ok || !bootstrapResponse.ok) throw new Error('Source unavailable');
    const [fixtures,bootstrap] = await Promise.all([fixturesResponse.json(),bootstrapResponse.json()]);
    if (!Array.isArray(fixtures) || !String(bootstrap.events?.[0]?.deadline_time || '').startsWith('2026')) throw new Error('Season not verified');
    const playerIds = [...new Set((memberships||[]).map(m=>m.fpl_id))];
    const stats = playerIds.length ? (await loadCustomScoreStats(playerIds)).rows : [];
    const result = calculateCupPreviewScores(stats,memberships||[],ids,fixtures);
    return NextResponse.json({...result,refreshedAt:new Date().toISOString()}, {headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({error:'Unable to verify cup preview scores. Try again after refreshing stats.'},{status:503});
  }
}
