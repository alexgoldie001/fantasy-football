import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { collectFixtureScores } from '@/lib/fixture-sync';
import { fixtureCustomScore } from '@/lib/fixture-custom-score';
import { leaguePosition } from '@/lib/tff-position';
import { calculateCupPreviewScores } from '@/lib/cup-preview-scores';

/** Refresh the admin preview in memory only; never writes league or cup data. */
export async function POST(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const db=supabaseAdmin();
    const [{data:squads,error:squadError},fixturesResponse,bootstrapResponse]=await Promise.all([
      db.from('squads').select('id').eq('league_id',admin.leagueId),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
    ]);
    if (squadError || !fixturesResponse.ok || !bootstrapResponse.ok) throw new Error('FPL or league data is unavailable.');
    const [fixtures,bootstrap]=await Promise.all([fixturesResponse.json(),bootstrapResponse.json()]);
    if (!Array.isArray(fixtures) || !String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026')) throw new Error('The FPL season could not be verified.');
    const ids=(squads||[]).map(s=>s.id);
    if (!ids.length) throw new Error('No managers found.');
    const {data:memberships,error:membershipError}=await db.from('squad_players').select('squad_id,fpl_id,acquired_at,released_at').in('squad_id',ids);
    if (membershipError) throw membershipError;
    const playerIds=[...new Set((memberships||[]).map(m=>m.fpl_id))];
    if (!playerIds.length) return NextResponse.json({scores:{},recordedWeeks:[],unverifiedWeeks:[]});
    const {data:players,error:playerError}=await db.from('fpl_players_2026_27').select('fpl_id,position,web_name,first_name,second_name,team_name').eq('season','2026/27').in('fpl_id',playerIds);
    if (playerError || (players||[]).length!==playerIds.length) throw new Error('Player positions could not be verified.');
    const positions=new Map((players||[]).map(p=>[p.fpl_id,leaguePosition(p)]));
    const records=(await collectFixtureScores(true)).filter(r=>positions.has(r.fpl_id));
    const unverifiedWeeks=[...new Set<number>(records.filter(r=>r.raw?.cup_incomplete).map(r=>r.gameweek))].sort((a,b)=>a-b);
    const stats=records.filter(r=>!unverifiedWeeks.includes(r.gameweek)).map(r=>({fixture_id:r.fixture_id,fpl_id:r.fpl_id,gameweek:r.gameweek,kickoff_at:r.kickoff_at,points:fixtureCustomScore(r,positions.get(r.fpl_id)!),goals:r.goals,assists:r.assists,clean_sheets:r.clean_sheets,position:positions.get(r.fpl_id)!}));
    const result=calculateCupPreviewScores(stats,memberships||[],ids,fixtures);
    return NextResponse.json({...result,unverifiedWeeks},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    return NextResponse.json({error:error instanceof Error?error.message:'Unable to refresh cup preview.'},{status:503});
  }
}
