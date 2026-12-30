import { NextRequest, NextResponse } from 'next/server';
import { leagueMemberFromRequest } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { loadLatestCupSnapshots } from '@/lib/cup-snapshots';

/** Read only the published competition belonging to the signed-in league. */
export async function GET(request:NextRequest) {
  const member=await leagueMemberFromRequest(request);
  if (!member?.leagueId) return NextResponse.json({error:'League membership required.'},{status:403});
  try {
    const db=supabaseAdmin();
    const {data:competition,error}=await db.from('cup_v2_competitions').select('id,season,status').eq('league_id',member.leagueId).eq('season','2026/27').eq('status','published').maybeSingle();
    if(error) throw error;
    if(!competition) return NextResponse.json({competition:null},{headers:{'Cache-Control':'no-store'}});
    const id=competition.id;
    const [groups,entries,rounds,fixtures,matches,snapshots,squads,profiles]=await Promise.all([
      db.from('cup_v2_groups').select('id,name,sort_order').eq('competition_id',id).order('sort_order'),
      db.from('cup_v2_entries').select('id,group_id,squad_id,seed').eq('competition_id',id).order('seed'),
      db.from('cup_v2_rounds').select('id,tournament,round_key,round_order,fpl_gameweek,status,revision').eq('competition_id',id).order('round_order'),
      db.from('cup_v2_round_fpl_fixtures').select('round_id,fpl_fixture_id').eq('competition_id',id),
      db.from('cup_v2_matches').select('id,round_id,group_id,match_number,home_entry_id,away_entry_id,home_placeholder,away_placeholder,winner_entry_id,status').eq('competition_id',id).order('match_number'),
      loadLatestCupSnapshots(id),
      db.from('squads').select('id,name,manager_id').eq('league_id',member.leagueId),
      db.from('profiles').select('id,display_name').eq('league_id',member.leagueId),
    ]);
    if ([groups,entries,rounds,fixtures,matches,squads,profiles].some(result=>result.error)) throw new Error('Unable to load the saved cup competition.');
    const names=new Map((profiles.data||[]).map(p=>[p.id,p.display_name]));
    const teams=new Map((squads.data||[]).map(s=>[s.id,{team:s.name,manager:names.get(s.manager_id)||'Manager'}]));
    return NextResponse.json({competition,groups:groups.data,entries:(entries.data||[]).map(e=>({...e,...teams.get(e.squad_id)})),rounds:rounds.data,fixtures:fixtures.data,matches:(matches.data||[]).map(m=>({...m,score:snapshots.get(m.id)||null}))},{headers:{'Cache-Control':'no-store'}});
  } catch {return NextResponse.json({error:'Unable to load the cup competition.'},{status:500});}
}
