-- Award a non-drawn final or replay, propagating a replay winner to its final.
create or replace function public.cup_v2_award_final(p_league uuid,p_match uuid)
returns uuid language plpgsql security definer set search_path='' as $function$
declare
  m public.cup_v2_matches%rowtype; r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype;
  home_score integer; away_score integer; winner uuid; prior_id uuid;
begin
  select * into strict m from public.cup_v2_matches where id=p_match for update;
  select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=m.competition_id;
  select * into strict c from public.cup_v2_competitions where id=m.competition_id;
  if c.league_id<>p_league or c.status<>'published' or (r.round_key<>'final' and r.round_key not like 'final-replay-%') or m.status<>'complete' or m.home_entry_id is null or m.away_entry_id is null then raise exception 'Final is not complete'; end if;
  select home_points,away_points into strict home_score,away_score from public.cup_v2_score_snapshots where match_id=m.id and competition_id=c.id order by recorded_at desc,id desc limit 1;
  if home_score=away_score then return null; end if;
  winner:=case when home_score>away_score then m.home_entry_id else m.away_entry_id end;
  loop
    if m.winner_entry_id is not null and m.winner_entry_id<>winner then raise exception 'A different winner is already recorded'; end if;
    if winner not in (m.home_entry_id,m.away_entry_id) then raise exception 'Winner does not belong to the final'; end if;
    update public.cup_v2_matches set winner_entry_id=winner where id=m.id;
    exit when r.round_key='final';
    prior_id:=substring(r.round_key from length('final-replay-')+1)::uuid;
    select * into strict m from public.cup_v2_matches where id=prior_id and competition_id=c.id for update;
    select * into strict r from public.cup_v2_rounds where id=m.round_id and competition_id=c.id;
  end loop;
  return winner;
end $function$;
revoke all on function public.cup_v2_award_final(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_award_final(uuid,uuid) to service_role;
