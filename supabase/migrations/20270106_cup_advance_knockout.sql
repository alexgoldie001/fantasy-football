-- Advance a completed Knock Out match only when its result and tie-break can
-- be verified from cup records. A drawn final is reserved for a replay.
create or replace function public.cup_v2_advance_knockout(p_league uuid,p_match uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype;
  c public.cup_v2_competitions%rowtype; home_score integer; away_score integer;
  home_rank integer; away_rank integer; winner uuid; feeder text;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or r.tournament<>'knockout' or m.status<>'complete' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Knock Out match is not complete'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where competition_id=c.id and match_id=m.id order by recorded_at desc,id desc limit 1;
  if home_score>away_score then winner:=m.home_entry_id;
  elsif away_score>home_score then winner:=m.away_entry_id;
  elsif r.round_key='final' or r.round_key like 'final-replay-%' then return null;
  else
    select league_position into home_rank from public.cup_v2_round_league_positions where round_id=r.id and entry_id=m.home_entry_id and competition_id=c.id;
    select league_position into away_rank from public.cup_v2_round_league_positions where round_id=r.id and entry_id=m.away_entry_id and competition_id=c.id;
    if home_rank is null or away_rank is null or home_rank=away_rank then return null; end if;
    winner:=case when home_rank<away_rank then m.home_entry_id else m.away_entry_id end;
  end if;
  if m.winner_entry_id is not null and m.winner_entry_id<>winner then raise exception 'A different winner is already recorded'; end if;
  update public.cup_v2_matches set winner_entry_id=winner where id=m.id;
  feeder:=case r.round_key when 'opening' then 'Winner of match '||m.match_number when 'quarter' then 'Winner of quarter-final '||m.match_number when 'semi' then 'Winner of semi-final '||m.match_number else null end;
  if feeder is not null then
    if exists(select 1 from public.cup_v2_matches next_match join public.cup_v2_rounds nr on nr.id=next_match.round_id where next_match.competition_id=c.id and nr.tournament='knockout' and (next_match.home_placeholder=feeder or next_match.away_placeholder=feeder) and next_match.status not in ('pending','ready')) then raise exception 'The next match has already started'; end if;
    if exists(select 1 from public.cup_v2_matches next_match join public.cup_v2_rounds nr on nr.id=next_match.round_id where next_match.competition_id=c.id and nr.tournament='knockout' and ((next_match.home_placeholder=feeder and next_match.home_entry_id is not null and next_match.home_entry_id<>winner) or (next_match.away_placeholder=feeder and next_match.away_entry_id is not null and next_match.away_entry_id<>winner))) then raise exception 'The next match has a different participant'; end if;
    update public.cup_v2_matches next_match set
      home_entry_id=case when home_placeholder=feeder then winner else home_entry_id end,
      away_entry_id=case when away_placeholder=feeder then winner else away_entry_id end
    where next_match.competition_id=c.id and (home_placeholder=feeder or away_placeholder=feeder) and exists(select 1 from public.cup_v2_rounds nr where nr.id=next_match.round_id and nr.tournament='knockout');
    update public.cup_v2_matches set status='ready' where competition_id=c.id and status='pending' and home_entry_id is not null and away_entry_id is not null;
  end if;
  return winner;
end $function$;
revoke all on function public.cup_v2_advance_knockout(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_advance_knockout(uuid,uuid) to service_role;
