-- Service-only exceptional result: does not touch league or squad records.
create or replace function public.cup_v2_record_final_coin_toss(p_league uuid,p_actor uuid,p_match uuid,p_winner uuid)
returns void language plpgsql security definer set search_path='' as $function$
declare
  match_row public.cup_v2_matches%rowtype;
  competition_league uuid; competition_status text; round_key text; gameweek integer;
  score_home integer; score_away integer; prior_id uuid;
begin
  if not exists(select 1 from public.profiles where id=p_actor and league_id=p_league and is_admin=true) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  select * into strict match_row from public.cup_v2_matches where id=p_match for update;
  select league_id,status into strict competition_league,competition_status from public.cup_v2_competitions where id=match_row.competition_id;
  select r.round_key,r.fpl_gameweek into strict round_key,gameweek from public.cup_v2_rounds r where r.id=match_row.round_id and r.competition_id=match_row.competition_id;
  if competition_league<>p_league or competition_status<>'published' or (round_key<>'final' and round_key not like 'final-replay-%') or gameweek<>38 or match_row.status<>'complete' or match_row.winner_entry_id is not null then
    raise exception 'Coin toss is not available for this match';
  end if;
  if p_winner is null or (p_winner is distinct from match_row.home_entry_id and p_winner is distinct from match_row.away_entry_id) then
    raise exception 'Winner must be a finalist';
  end if;
  select s.home_points,s.away_points into score_home,score_away from public.cup_v2_score_snapshots s where s.match_id=p_match and s.competition_id=match_row.competition_id order by s.recorded_at desc,s.id desc limit 1;
  if score_home is null or score_home<>score_away then raise exception 'The completed final must be drawn'; end if;
  update public.cup_v2_matches set winner_entry_id=p_winner where id=p_match;
  while round_key like 'final-replay-%' loop
    prior_id:=substring(round_key from length('final-replay-')+1)::uuid;
    select * into strict match_row from public.cup_v2_matches where id=prior_id and competition_id=match_row.competition_id for update;
    if (p_winner is distinct from match_row.home_entry_id and p_winner is distinct from match_row.away_entry_id) or (match_row.winner_entry_id is not null and match_row.winner_entry_id<>p_winner) then raise exception 'The prior final cannot accept this winner'; end if;
    update public.cup_v2_matches set winner_entry_id=p_winner where id=match_row.id;
    select r.round_key into strict round_key from public.cup_v2_rounds r where r.id=match_row.round_id and r.competition_id=match_row.competition_id;
  end loop;
  insert into public.cup_v2_audit_log(competition_id,actor_id,action,details)
    values(match_row.competition_id,p_actor,'final_coin_toss',jsonb_build_object('match_id',p_match,'winner_entry_id',p_winner,'gameweek',gameweek,'home_points',score_home,'away_points',score_away));
end $function$;
revoke all on function public.cup_v2_record_final_coin_toss(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_record_final_coin_toss(uuid,uuid,uuid,uuid) to service_role;
