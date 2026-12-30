import { NextRequest, NextResponse } from 'next/server';
import { commissionerFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

/** Change a not-yet-started round. One group round is shared by all cups. */
export async function PATCH(request:NextRequest) {
  const admin=await commissionerFromRequest(request);
  if (!admin?.leagueId) return NextResponse.json({error:'Admin access required.'},{status:403});
  try {
    const body=await request.json();
    if(typeof body.roundId!=='string' || !Number.isInteger(body.revision) || !Number.isInteger(body.gameweek) || body.gameweek<1 || body.gameweek>38) return NextResponse.json({error:'Choose a valid round and gameweek.'},{status:400});
    const db=supabaseAdmin();
    const {data:competition,error:competitionError}=await db.from('cup_v2_competitions').select('id').eq('league_id',admin.leagueId).eq('season','2026/27').eq('status','published').maybeSingle();
    if(competitionError || !competition) throw new Error('Published cups not found.');
    const [{data:rounds,error:roundError},{data:oldFixtures,error:oldError},response]=await Promise.all([
      db.from('cup_v2_rounds').select('id,tournament,round_key,round_order,fpl_gameweek,status,revision').eq('competition_id',competition.id),
      db.from('cup_v2_round_fpl_fixtures').select('fpl_fixture_id').eq('competition_id',competition.id).eq('round_id',body.roundId),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
    ]);
    if(roundError||oldError||!response.ok) throw new Error('Unable to verify the round and FPL fixtures.');
    const round=(rounds||[]).find(r=>r.id===body.roundId);
    if(!round || round.revision!==body.revision) throw new Error('This round changed. Refresh the page and try again.');
    const fixtures=await response.json();
    if(!Array.isArray(fixtures)) throw new Error('FPL fixture data is unavailable.');
    const oldIds=new Set((oldFixtures||[]).map(f=>f.fpl_fixture_id));
    const old=fixtures.filter(f=>oldIds.has(f.id));
    if(old.length!==oldIds.size || old.some(f=>f.started || (f.kickoff_time && Date.parse(f.kickoff_time)<=Date.now()))) throw new Error('The round has started or its previous fixtures cannot be verified.');
    const chosen=fixtures.filter(f=>f.event===body.gameweek);
    if(chosen.some(f=>f.started || (f.kickoff_time && Date.parse(f.kickoff_time)<=Date.now()))) throw new Error('The selected gameweek has already started.');
    if(round.round_key.startsWith('final-replay-')) {
      const originalId=round.round_key.slice('final-replay-'.length);
      const {data:original,error:originalError}=await db.from('cup_v2_matches').select('round_id').eq('competition_id',competition.id).eq('id',originalId).maybeSingle();
      const originalRound=(rounds||[]).find(r=>r.id===original?.round_id);
      if(originalError || !originalRound?.fpl_gameweek || body.gameweek<=originalRound.fpl_gameweek) throw new Error('The replay must be after the drawn final.');
    }
    const others=round.round_key.startsWith('final-replay-')?[]:(rounds||[]).filter(r=>r.tournament===round.tournament && r.id!==round.id && !r.round_key.startsWith('final-replay-'));
    for(const other of others) {
      if(other.fpl_gameweek==null) continue;
      // The playoff and the other groups' sixth round may share a gameweek.
      const shared=round.tournament==='group_cups' && [round.round_key,other.round_key].sort().join('|')==='group-6|playoff';
      if(other.round_order<round.round_order && (shared?other.fpl_gameweek>body.gameweek:other.fpl_gameweek>=body.gameweek)) throw new Error('Cup rounds must remain in order.');
      if(other.round_order>round.round_order && (shared?other.fpl_gameweek<body.gameweek:other.fpl_gameweek<=body.gameweek)) throw new Error('Cup rounds must remain in order.');
    }
    const {data:revision,error}=await db.rpc('cup_v2_change_round',{p_league:admin.leagueId,p_actor:admin.id,p_round:round.id,p_revision:body.revision,p_gameweek:body.gameweek,p_fixture_ids:chosen.map(f=>f.id)});
    if(error) throw new Error('Unable to save the round; it may have changed or started.');
    return NextResponse.json({revision},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {return NextResponse.json({error:error instanceof Error?error.message:'Unable to change the round.'},{status:400});}
}
