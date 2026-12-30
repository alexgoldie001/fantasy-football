-- Create a replay for a completed drawn final, in the next FPL gameweek.
-- The admin can subsequently move its round using cup_v2_change_round.
create or replace function public.cup_v2_create_final_replay(p_league uuid,p_match uuid,p_fixture_ids integer[])
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype;
  home_score integer; away_score integer; replay_round uuid; replay_match uuid; next_order integer; fixture integer;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id for update;
  if c.league_id<>p_league or c.status<>'published' or (r.round_key<>'final' and r.round_key not like 'final-replay-%') or r.fpl_gameweek is null or r.fpl_gameweek>=38 or m.status<>'complete' or m.winner_entry_id is not null or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Replay is not available'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where match_id=m.id and competition_id=c.id order by recorded_at desc,id desc limit 1;
  if home_score<>away_score then raise exception 'Final is not drawn'; end if;
  if p_fixture_ids is null or cardinality(p_fixture_ids)>30 or exists(select 1 from unnest(p_fixture_ids) x where x is null or x<1) or (select count(distinct x) from unnest(p_fixture_ids) x)<>cardinality(p_fixture_ids) then raise exception 'Invalid replay fixtures'; end if;
  select id into replay_round from public.cup_v2_rounds where competition_id=c.id and tournament=r.tournament and round_key='final-replay-'||m.id::text;
  if replay_round is not null then select id into strict replay_match from public.cup_v2_matches where competition_id=c.id and round_id=replay_round; return replay_match; end if;
  select coalesce(max(round_order),0)+1 into next_order from public.cup_v2_rounds where competition_id=c.id and tournament=r.tournament;
  insert into public.cup_v2_rounds(competition_id,tournament,round_key,round_order,fpl_gameweek,status) values(c.id,r.tournament,'final-replay-'||m.id::text,next_order,r.fpl_gameweek+1,'scheduled') returning id into replay_round;
  foreach fixture in array p_fixture_ids loop insert into public.cup_v2_round_fpl_fixtures(competition_id,round_id,fpl_fixture_id) values(c.id,replay_round,fixture); end loop;
  insert into public.cup_v2_matches(competition_id,round_id,group_id,match_number,home_entry_id,away_entry_id,status) values(c.id,replay_round,m.group_id,1,m.home_entry_id,m.away_entry_id,'ready') returning id into replay_match;
  insert into public.cup_v2_audit_log(competition_id,action,details) values(c.id,'final_replay_scheduled',jsonb_build_object('original_match_id',m.id,'replay_match_id',replay_match,'gameweek',r.fpl_gameweek+1));
  return replay_match;
end $function$;
revoke all on function public.cup_v2_create_final_replay(uuid,uuid,integer[]) from public,anon,authenticated;
grant execute on function public.cup_v2_create_final_replay(uuid,uuid,integer[]) to service_role;
