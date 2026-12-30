import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { validateCupDateSet } from '@/lib/cup-date-sets';

/** Change a not-yet-started round. One group round is shared by all cups. */
export async function PATCH(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const body=await request.json();
    if(typeof body.roundId!=='string' || !Number.isInteger(body.revision) || !Array.isArray(body.fixtureIds) || body.fixtureIds.some((id:unknown)=>!Number.isInteger(id))) return NextResponse.json({error:'Choose a valid round and date period.'},{status:400});
    const db=supabaseAdmin();
    const {data:competition,error:competitionError}=await db.from('cup_v2_competitions').select('id').eq('league_id',admin.leagueId).eq('season','2026/27').eq('status','published').maybeSingle();
    if(competitionError || !competition) throw new Error('Published cups not found.');
    const [{data:rounds,error:roundError},{data:oldFixtures,error:oldError},response]=await Promise.all([
      db.from('cup_v2_rounds').select('id,tournament,round_key,round_order,fpl_gameweek,status,revision').eq('competition_id',competition.id),
      db.from('cup_v2_round_fpl_fixtures').select('round_id,fpl_fixture_id').eq('competition_id',competition.id),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
    ]);
    if(roundError||oldError||!response.ok) throw new Error('Unable to verify the round and FPL fixtures.');
    const round=(rounds||[]).find(r=>r.id===body.roundId);
    if(!round || round.revision!==body.revision) throw new Error('This round changed. Refresh the page and try again.');
    const fixtures=await response.json();
    if(!Array.isArray(fixtures)) throw new Error('FPL fixture data is unavailable.');
    const oldIds=new Set((oldFixtures||[]).filter(f=>f.round_id===body.roundId).map(f=>f.fpl_fixture_id));
    const old=fixtures.filter(f=>oldIds.has(f.id));
    if(old.length!==oldIds.size || old.some(f=>f.started || (f.kickoff_time && Date.parse(f.kickoff_time)<=Date.now()))) throw new Error('The round has started or its previous fixtures cannot be verified.');
    validateCupDateSet(body.fixtureIds,fixtures.map(f=>({id:f.id,homeId:f.team_h,awayId:f.team_a,kickoff:f.kickoff_time,started:f.started})));
    const chosen=fixtures.filter(f=>body.fixtureIds.includes(f.id));
    if(chosen.some(f=>!Number.isInteger(f.event)))throw new Error('A fixture has no FPL gameweek.');
    const gameweek=Math.max(...chosen.map(f=>f.event));
    const first=Math.min(...chosen.map(f=>Date.parse(f.kickoff_time))),last=Math.max(...chosen.map(f=>Date.parse(f.kickoff_time)));
    if(round.round_key.startsWith('final-replay-')) {
      const originalId=round.round_key.slice('final-replay-'.length);
      const {data:original,error:originalError}=await db.from('cup_v2_matches').select('round_id').eq('competition_id',competition.id).eq('id',originalId).maybeSingle();
      const originalRound=(rounds||[]).find(r=>r.id===original?.round_id);
      const originalIds=(oldFixtures||[]).filter(f=>f.round_id===originalRound?.id).map(f=>f.fpl_fixture_id);const originalMatches=fixtures.filter(f=>originalIds.includes(f.id));
      if(originalError || !originalRound || originalMatches.length!==originalIds.length || !originalIds.length || originalMatches.some(f=>!f.kickoff_time || Date.parse(f.kickoff_time)>=first)) throw new Error('The replay must be after the drawn final.');
    }
    const others=round.round_key.startsWith('final-replay-')?[]:(rounds||[]).filter(r=>r.tournament===round.tournament && r.id!==round.id && !r.round_key.startsWith('final-replay-'));
    for(const other of others) {
      const ids=(oldFixtures||[]).filter(f=>f.round_id===other.id).map(f=>f.fpl_fixture_id);const otherFixtures=fixtures.filter(f=>ids.includes(f.id));
      if(!ids.length||otherFixtures.length!==ids.length||otherFixtures.some(f=>!f.kickoff_time))throw new Error('Another round has unconfirmed dates; review it first.');
      const otherFirst=Math.min(...otherFixtures.map(f=>Date.parse(f.kickoff_time))),otherLast=Math.max(...otherFixtures.map(f=>Date.parse(f.kickoff_time)));
      // The playoff and the other groups' sixth round may share a gameweek.
      const shared=round.tournament==='group_cups' && [round.round_key,other.round_key].sort().join('|')==='group-6|playoff';
      if(other.round_order<round.round_order && (shared?otherFirst>first:otherLast>=first)) throw new Error('Cup rounds must remain in order.');
      if(other.round_order>round.round_order && (shared?otherFirst<first:otherFirst<=last)) throw new Error('Cup rounds must remain in order.');
    }
    const {data:revision,error}=await db.rpc('cup_v2_change_round',{p_league:admin.leagueId,p_actor:admin.id,p_round:round.id,p_revision:body.revision,p_gameweek:gameweek,p_fixture_ids:chosen.map(f=>f.id)});
    if(error) throw new Error('Unable to save the round; it may have changed or started.');
    return NextResponse.json({revision},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {return NextResponse.json({error:error instanceof Error?error.message:'Unable to change the round.'},{status:400});}
}
