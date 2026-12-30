import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { scoreBoard } from '@/lib/scoreboard';
import { loadCustomScoreStats } from '@/lib/custom-score-stats';
import { calculateCupPreviewScores } from '@/lib/cup-preview-scores';
import { buildCupDryRunPlan } from '@/lib/cup-dry-run-plan';

/** Admin-only integration test. The database RPC rolls back all cup writes. */
export async function POST(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const db=supabaseAdmin();
    const [{data:squads,error:squadError},{data:drawRow,error:drawError},standings,fixturesResponse,bootstrapResponse] = await Promise.all([
      db.from('squads').select('id').eq('league_id',admin.leagueId),
      db.from('knockout_draws').select('draw').eq('league_id',admin.leagueId).eq('season','2026/27').maybeSingle(),
      scoreBoard('season'),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
    ]);
    if (squadError || drawError || !fixturesResponse.ok || !bootstrapResponse.ok) throw new Error('Unable to load the league and FPL data.');
    const ids=new Set((squads||[]).map(s=>s.id));
    const managers=standings.rows.filter(row=>ids.has(row.id)).map(row=>({id:row.id,manager:row.manager}));
    if (managers.length!==13 || !drawRow?.draw) throw new Error('The test requires 13 managers and a saved Knock Out draw.');
    const [fixtures,bootstrap]=await Promise.all([fixturesResponse.json(),bootstrapResponse.json()]);
    if (!Array.isArray(fixtures) || !String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026')) throw new Error('The FPL season could not be verified.');
    const {data:memberships,error:membershipError}=await db.from('squad_players').select('squad_id,fpl_id,acquired_at,released_at').in('squad_id',[...ids]);
    if (membershipError) throw new Error('Unable to load squad ownership.');
    const playerIds=[...new Set((memberships||[]).map(m=>m.fpl_id))];
    const stats=playerIds.length?(await loadCustomScoreStats(playerIds)).rows:[];
    const totals=calculateCupPreviewScores(stats,memberships||[],[...ids],fixtures);
    const gameweek=[...totals.recordedWeeks].reverse().find(gw=>{
      const matches=fixtures.filter((f:{event:number;finished:boolean})=>f.event===gw && f.finished);
      const all=fixtures.filter((f:{event:number})=>f.event===gw);
      return all.length===10 && matches.length===10 && new Set(all.flatMap((f:{team_h:number;team_a:number})=>[f.team_h,f.team_a])).size===20;
    });
    if (!gameweek) throw new Error('No completed full FPL gameweek with stored scores was found for the test.');
    const fixtureIds=fixtures.filter((f:{event:number})=>f.event===gameweek).map((f:{id:number})=>f.id);
    const plan=buildCupDryRunPlan(managers,drawRow.draw,gameweek,fixtureIds,totals.scores[String(gameweek)]||{});
    if (plan.ruleChecks.playoff!=='decided' || plan.ruleChecks.knockoutDraw!=='decided' || plan.ruleChecks.knockoutWinner!=='second') throw new Error('The cup tie-break checks failed.');
    const {data:result,error:rpcError}=await db.rpc('cup_v2_test_draft',{p_league:admin.leagueId,p_actor:admin.id,p_plan:plan});
    if (rpcError || !result?.rolledBack) throw new Error('The database test did not complete safely.');
    return NextResponse.json({result,gameweek,ruleChecks:plan.ruleChecks,groups:plan.standings.map(g=>({name:g.name,qualification:g.qualification}))},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    return NextResponse.json({error:error instanceof Error?error.message:'Unable to run the cup test.'},{status:500});
  }
}
