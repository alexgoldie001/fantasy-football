-- Prevent a refresh started against an old schedule from saving scores after
-- an admin has moved the round. Both operations lock the same cup round row.
create or replace function public.cup_v2_save_score_for_revision(p_league uuid,p_match uuid,p_revision integer,p_home integer,p_away integer,p_complete boolean,p_source text)
returns void language plpgsql security definer set search_path='' as $function$
declare r public.cup_v2_rounds%rowtype;
begin
  select round_row.* into strict r from public.cup_v2_rounds round_row join public.cup_v2_matches m on m.round_id=round_row.id and m.competition_id=round_row.competition_id where m.id=p_match for update of round_row;
  if p_revision is null or r.revision<>p_revision then raise exception 'Cup round changed during refresh'; end if;
  perform public.cup_v2_save_score(p_league,p_match,p_home,p_away,p_complete,p_source);
end $function$;
revoke all on function public.cup_v2_save_score_for_revision(uuid,uuid,integer,integer,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.cup_v2_save_score_for_revision(uuid,uuid,integer,integer,integer,boolean,text) to service_role;
