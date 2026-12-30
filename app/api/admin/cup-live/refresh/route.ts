import { NextRequest, NextResponse } from 'next/server';
import { cronAuthorised, leagueMemberFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { randomUUID } from 'node:crypto';
import { collectFixtureScores } from '@/lib/fixture-sync';
import { fixtureCustomScore } from '@/lib/fixture-custom-score';
import { leaguePosition } from '@/lib/tff-position';
import { scoreCupRound } from '@/lib/cup-fixture-scores';
import { groupProgression } from '@/lib/cup-live-progression';
import { loadLatestCupSnapshots } from '@/lib/cup-snapshots';
import { rankLeagueForCup } from '@/lib/cup-league-positions';

/** Refresh cup match snapshots without writing to league scoring tables. */
export async function POST(request:NextRequest) {
  const isCron=cronAuthorised(request);
  const member=isCron?null:await leagueMemberFromRequest(request);
  let leagueId=member?.leagueId||null;
  if(isCron) {try {const body=await request.json();if(typeof body.leagueId==='string')leagueId=body.leagueId;}catch{/* Require a league identifier. */}}
  if(!leagueId) return NextResponse.json({error:'League membership required.'},{status:403});
  const db=supabaseAdmin(),lockToken=randomUUID();
  let lockedCompetition:string|null=null;
  try {
    const {data:competition,error:competitionError}=await db.from('cup_v2_competitions').select('id').eq('league_id',leagueId).eq('season','2026/27').eq('status','published').maybeSingle();
    if(competitionError || !competition) throw new Error('Published cups not found.');
    const cid=competition.id;
    const {data:claimed,error:claimError}=await db.rpc('cup_v2_claim_refresh',{p_league:leagueId,p_competition:cid,p_token:lockToken});
    if(claimError) throw new Error('Cup refresh protection is unavailable.');
    if(!claimed) return NextResponse.json({started:false,message:'Cup scores were recently refreshed or an update is already running. Please wait one minute.'},{status:202});
    lockedCompetition=cid;
    const [entriesResult,roundsResult,assignedResult,matchesResult,squadsResult,fixturesResponse,bootstrapResponse]=await Promise.all([
      db.from('cup_v2_entries').select('id,squad_id,group_id').eq('competition_id',cid),
      db.from('cup_v2_rounds').select('id,tournament,round_key,round_order,fpl_gameweek,revision').eq('competition_id',cid).order('round_order'),
      db.from('cup_v2_round_fpl_fixtures').select('round_id,fpl_fixture_id').eq('competition_id',cid),
      db.from('cup_v2_matches').select('id,round_id,group_id,home_entry_id,away_entry_id,winner_entry_id,status').eq('competition_id',cid),
      db.from('squads').select('id,name').eq('league_id',leagueId),
      fetch('https://fantasy.premierleague.com/api/fixtures/',{cache:'no-store'}),
      fetch('https://fantasy.premierleague.com/api/bootstrap-static/',{cache:'no-store'}),
    ]);
    if([entriesResult,roundsResult,assignedResult,matchesResult,squadsResult].some(r=>r.error)||!fixturesResponse.ok||!bootstrapResponse.ok) throw new Error('Unable to load cup or FPL data.');
    const [fixtures,bootstrap]=await Promise.all([fixturesResponse.json(),bootstrapResponse.json()]);
    if(!Array.isArray(fixtures)||!String(bootstrap.events?.[0]?.deadline_time||'').startsWith('2026')) throw new Error('Unable to verify the FPL season.');
    const entries=entriesResult.data||[], squadIds=entries.map(e=>e.squad_id);
    if(!squadIds.length) throw new Error('Cup entries are missing.');
    const {data:memberships,error:membershipError}=await db.from('squad_players').select('squad_id,fpl_id,acquired_at,released_at').in('squad_id',squadIds);
    if(membershipError || (memberships||[]).length>=1000) throw new Error('Squad ownership could not be fully loaded.');
    const playerIds=[...new Set((memberships||[]).map(m=>m.fpl_id))];
    if(!playerIds.length) throw new Error('Squad ownership has not been recorded.');
    const {data:players,error:playerError}=await db.from('fpl_players_2026_27').select('fpl_id,position,web_name,first_name,second_name,team_name').eq('season','2026/27').in('fpl_id',playerIds);
    if(playerError||(players||[]).length!==playerIds.length) throw new Error('Player positions could not be verified.');
    const positions=new Map((players||[]).map(p=>[p.fpl_id,leaguePosition(p)]));
    const records=(await collectFixtureScores(true)).filter(r=>positions.has(r.fpl_id));
    const stats=records.map(r=>({fixture_id:r.fixture_id,fpl_id:r.fpl_id,gameweek:r.gameweek,kickoff_at:r.kickoff_at,points:fixtureCustomScore(r,positions.get(r.fpl_id)!),goals:r.goals,assists:r.assists,clean_sheets:r.clean_sheets,position:positions.get(r.fpl_id)!}));
    const checked=new Set((bootstrap.events||[]).filter((e:{data_checked:boolean})=>e.data_checked).map((e:{id:number})=>e.id));
    const fixtureData=fixtures.map((f:{id:number;started:boolean;finished:boolean;event:number|null})=>({id:f.id,started:Boolean(f.started),finished:Boolean(f.finished),statsFinal:checked.has(f.event)}));
    const entryToSquad=new Map(entries.map(e=>[e.id,e.squad_id]));
    let saved=0; const warnings:string[]=[];
    const teamNames=new Map((squadsResult.data||[]).map(s=>[s.id,s.name]));
    if(entries.some(e=>!teamNames.has(e.squad_id))) throw new Error('A cup manager is no longer in the league.');
    // Capture the league order only when no earlier Premier League fixture can
    // still change it before this Knock Out round begins. Never fabricate a
    // missed snapshot after kickoff; a tie then remains awaiting review.
    for(const round of (roundsResult.data||[]).filter(r=>r.tournament==='knockout'&&['opening','quarter','semi'].includes(r.round_key))) {
      const ids=(assignedResult.data||[]).filter(f=>f.round_id===round.id).map(f=>f.fpl_fixture_id);
      const chosen=fixtures.filter((f:{id:number})=>ids.includes(f.id));
      const dates=chosen.map((f:{kickoff_time:string|null})=>f.kickoff_time).filter((d:unknown):d is string=>typeof d==='string'&&Number.isFinite(Date.parse(d))).sort();
      if(chosen.length!==ids.length || dates.length!==chosen.length || !dates.length) continue;
      const kickoff=dates[0],kickoffMs=Date.parse(kickoff),now=Date.now();
      if(kickoffMs<=now||kickoffMs>now+48*60*60*1000) continue;
      const prior=fixtures.filter((f:{kickoff_time:string|null})=>f.kickoff_time&&Date.parse(f.kickoff_time)<kickoffMs);
      if(prior.some((f:{started:boolean;finished:boolean})=>!f.started||!f.finished) || records.some(r=>Date.parse(r.kickoff_at)<kickoffMs&&r.raw?.cup_incomplete)) {warnings.push(`GW${round.fpl_gameweek}: the pre-round league order is awaiting earlier fixtures or complete statistics.`);continue;}
      try {
        const rankings=rankLeagueForCup(entries.map(e=>({entryId:e.id,squadId:e.squad_id,team:teamNames.get(e.squad_id)!})),stats,memberships||[],kickoff);
        const {error}=await db.rpc('cup_v2_capture_positions',{p_league:leagueId,p_round:round.id,p_kickoff:kickoff,p_positions:rankings});
        if(error) warnings.push(`GW${round.fpl_gameweek}: unable to save the pre-round league order.`);
      } catch {warnings.push(`GW${round.fpl_gameweek}: unable to verify the pre-round league order.`);}
    }
    for(const round of roundsResult.data||[]) {
      const ids=(assignedResult.data||[]).filter(f=>f.round_id===round.id).map(f=>f.fpl_fixture_id);
      const startedIds=fixtureData.filter((f:{id:number;started:boolean})=>ids.includes(f.id)&&f.started).map((f:{id:number})=>f.id);
      if(records.some(r=>ids.includes(r.fixture_id)&&r.raw?.cup_incomplete)) {warnings.push(`GW${round.fpl_gameweek}: fixture-specific statistics need review.`);continue;}
      const result=scoreCupRound({fixtureIds:ids,fixtures:fixtureData,verifiedFixtureIds:startedIds,stats,memberships:memberships||[],squadIds});
      if(result.status==='unavailable') {warnings.push(`GW${round.fpl_gameweek}: ${result.reason}`);continue;}
      if(result.status==='scheduled') continue;
      for(const match of (matchesResult.data||[]).filter(m=>m.round_id===round.id && m.home_entry_id && m.away_entry_id)) {
        const home=entryToSquad.get(match.home_entry_id!),away=entryToSquad.get(match.away_entry_id!);
        if(!home||!away) throw new Error('A cup match has an invalid participant.');
        const complete=result.status==='complete';
        const {error}=await db.rpc('cup_v2_save_score_for_revision',{p_league:leagueId,p_match:match.id,p_revision:round.revision,p_home:result.totals[home],p_away:result.totals[away],p_complete:complete,p_source:complete?'fpl_verified':'fpl_provisional'});
        if(error) {warnings.push(`A GW${round.fpl_gameweek} result needs review before it can be updated.`);continue;}
        saved++;
        if(match.status==='complete' && match.winner_entry_id) continue;
        const isFinal=round.round_key==='final'||round.round_key.startsWith('final-replay-');
        if(complete && isFinal) {
          if(result.totals[home]===result.totals[away]) {
            if(!round.fpl_gameweek || round.fpl_gameweek>=38) warnings.push('A drawn gameweek 38 final needs an admin coin toss.');
            else {
              const nextFixtures=fixtures.filter((f:{event:number|null})=>f.event===round.fpl_gameweek!+1).map((f:{id:number})=>f.id);
              const {error:replayError}=await db.rpc('cup_v2_create_final_replay',{p_league:leagueId,p_match:match.id,p_fixture_ids:nextFixtures});
              if(replayError) warnings.push(`A GW${round.fpl_gameweek} final replay needs review.`);
            }
          } else {
            const {error:finalError}=await db.rpc('cup_v2_award_final',{p_league:leagueId,p_match:match.id});
            if(finalError) warnings.push(`A GW${round.fpl_gameweek} final result needs review.`);
          }
        } else if(complete && round.tournament==='knockout') {
          if(result.totals[home]===result.totals[away]) {
            const {data:positions,error:positionsError}=await db.from('cup_v2_round_league_positions').select('entry_id,captured_at').eq('competition_id',cid).eq('round_id',round.id);
            const selected=fixtures.filter((f:{id:number})=>ids.includes(f.id));
            const kickoffs=selected.map((f:{kickoff_time:string|null})=>f.kickoff_time).filter((d:unknown):d is string=>typeof d==='string'&&Number.isFinite(Date.parse(d))).sort();
            const times=new Set((positions||[]).map(p=>p.captured_at));
            const captured=times.size===1?Date.parse([...times][0]):NaN, first=kickoffs.length===selected.length&&kickoffs.length?Date.parse(kickoffs[0]):NaN;
            const intervening=fixtures.some((f:{kickoff_time:string|null})=>f.kickoff_time&&Date.parse(f.kickoff_time)>captured&&Date.parse(f.kickoff_time)<first);
            if(positionsError||(positions||[]).length!==entries.length||!Number.isFinite(captured)||!Number.isFinite(first)||captured>=first||intervening) {warnings.push(`GW${round.fpl_gameweek}: the pre-match league order could not be verified; the drawn tie has not advanced.`);continue;}
          }
          const {data:winner,error:advanceError}=await db.rpc('cup_v2_advance_knockout',{p_league:leagueId,p_match:match.id});
          if(advanceError || !winner) warnings.push(`A GW${round.fpl_gameweek} Knock Out match is awaiting its tie-break or replay.`);
        }
      }
    }
    // Re-read committed scores, so standings never use provisional results.
    const [{data:groupMatches,error:groupMatchError},latest]=await Promise.all([
      db.from('cup_v2_matches').select('id,round_id,group_id,home_entry_id,away_entry_id,winner_entry_id,status').eq('competition_id',cid),
      loadLatestCupSnapshots(cid),
    ]);
    if(groupMatchError) throw new Error('Cup standings could not be loaded.');
    const groupRoundIds=new Set((roundsResult.data||[]).filter(r=>r.tournament==='group_cups' && r.round_key.startsWith('group-')).map(r=>r.id));
    const groups=[...new Set(entries.map(e=>e.group_id))];
    for(const groupId of groups) {
      const groupEntries=entries.filter(e=>e.group_id===groupId).map(e=>e.id);
      const scheduled=(groupMatches||[]).filter(m=>m.group_id===groupId && groupRoundIds.has(m.round_id));
      if(scheduled.some(m=>!m.home_entry_id||!m.away_entry_id)) {warnings.push('A group fixture has missing participants.');continue;}
      const expected=scheduled.map(m=>({homeId:m.home_entry_id!,awayId:m.away_entry_id!}));
      const results=scheduled.map(m=>{const score=latest.get(m.id);return {homeId:m.home_entry_id!,awayId:m.away_entry_id!,homePoints:score?.home_points??0,awayPoints:score?.away_points??0,complete:m.status==='complete' && Boolean(score)};});
      const progress=groupProgression(groupEntries,results,expected);
      const q=progress.qualification;
      if(q.status==='unresolved-tie') {warnings.push('A group qualification tie needs review.');continue;}
      if(q.status!=='playoff' && q.status!=='final') continue;
      const finalRound=(roundsResult.data||[]).find(r=>r.tournament==='group_cups'&&r.round_key==='final');
      const finalMatch=(groupMatches||[]).find(m=>m.group_id===groupId&&m.round_id===finalRound?.id);
      const playoffRound=(roundsResult.data||[]).find(r=>r.tournament==='group_cups'&&r.round_key==='playoff');
      const playoffMatch=(groupMatches||[]).find(m=>m.group_id===groupId&&m.round_id===playoffRound?.id);
      if(q.status==='final'&&finalMatch?.home_entry_id===q.first&&finalMatch.away_entry_id===q.second) continue;
      if(q.status==='playoff'&&finalMatch?.home_entry_id===q.finalist&&playoffMatch?.home_entry_id===q.second&&playoffMatch.away_entry_id===q.third) continue;
      const {error}=await db.rpc('cup_v2_assign_group_qualifiers',{p_league:leagueId,p_group:groupId,p_first:q.status==='playoff'?q.finalist:q.first,p_second:q.second,p_third:q.status==='playoff'?q.third:null});
      if(error) warnings.push('A completed group qualification needs review.');
    }
    const playoffRound=(roundsResult.data||[]).find(r=>r.tournament==='group_cups'&&r.round_key==='playoff');
    for(const match of (groupMatches||[]).filter(m=>m.round_id===playoffRound?.id && m.status==='complete')) {
      const finalRound=(roundsResult.data||[]).find(r=>r.tournament==='group_cups'&&r.round_key==='final');
      const finalMatch=(groupMatches||[]).find(m=>m.group_id===match.group_id&&m.round_id===finalRound?.id);
      if(match.winner_entry_id&&finalMatch?.away_entry_id===match.winner_entry_id) continue;
      const {error}=await db.rpc('cup_v2_advance_playoff',{p_league:leagueId,p_match:match.id});
      if(error) warnings.push('A completed playoff needs review.');
    }
    return NextResponse.json({started:true,saved,warnings},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {return NextResponse.json({error:error instanceof Error?error.message:'Cup refresh failed.'},{status:503});}
  finally {if(lockedCompetition) {try {await db.rpc('cup_v2_finish_refresh',{p_league:leagueId,p_competition:lockedCompetition,p_token:lockToken});} catch {/* Lease expires automatically if the unlock fails. */}}}
}
