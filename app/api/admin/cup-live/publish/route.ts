import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { scoreBoard } from '@/lib/scoreboard';
import { buildCupLivePlan } from '@/lib/cup-live-plan';

/** Admin-only; the database publishes the complete cup draw atomically. */
export async function POST(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const body=await request.json();
    if (!Array.isArray(body.managerIds) || body.managerIds.length!==13 || body.managerIds.some((id:unknown)=>typeof id!=='string') || new Set(body.managerIds).size!==13) return NextResponse.json({error:'The preview must contain 13 distinct managers.'},{status:400});
    const db=supabaseAdmin();
    const [{data:squads,error:squadError},{data:draw,error:drawError},standings,bootstrapResponse,fixturesResponse]=await Promise.all([
      db.from('squads').select('id').eq('league_id',admin.leagueId),
      db.from('knockout_draws').select('draw').eq('league_id',admin.leagueId).eq('season','2026/27').maybeSingle(),
      scoreBoard('season'),
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
    ]);
    if (squadError||drawError||!bootstrapResponse.ok||!fixturesResponse.ok) throw new Error('Unable to verify the league draw and FPL fixtures.');
    const drawKey=(value:any)=>JSON.stringify({ties:value?.ties?.map((tie:any[])=>tie.map(player=>player.id)),quarters:value?.quarters});
    if(!body.draw || !draw?.draw || drawKey(body.draw)!==drawKey(draw.draw)) throw new Error('The saved Knock Out draw changed. Refresh the preview before publishing.');
    const ids=new Set((squads||[]).map(s=>s.id));
    if(ids.size!==13 || body.managerIds.some((id:string)=>!ids.has(id))) throw new Error('The league managers changed. Generate a new preview.');
    const byId=new Map(standings.rows.filter(row=>ids.has(row.id)).map(row=>[row.id,{id:row.id,manager:row.manager}]));
    if(byId.size!==13) throw new Error('Unable to verify every manager.');
    const [bootstrap,fixtures]=await Promise.all([bootstrapResponse.json(),fixturesResponse.json()]);
    if (!String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026') || !Array.isArray(fixtures)) throw new Error('The FPL season could not be verified.');
    if(!body.fixtureSets || typeof body.fixtureSets!=='object' || Array.isArray(body.fixtureSets)) throw new Error('Choose a date period for each cup round.');
    const plan=buildCupLivePlan(body.managerIds.map((id:string)=>byId.get(id)!),draw?.draw,body.schedule,fixtures,Date.now(),body.fixtureSets);
    const {data:competitionId,error}=await db.rpc('cup_v2_publish',{p_league:admin.leagueId,p_actor:admin.id,p_plan:plan});
    if (error?.code==='23505') return NextResponse.json({error:'The cups have already been published.'},{status:409});
    if (error || !competitionId) throw new Error('Unable to save the complete cup draw. No partial draw was published.');
    return NextResponse.json({competitionId},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    return NextResponse.json({error:error instanceof Error?error.message:'Unable to publish the cups.'},{status:400});
  }
}
