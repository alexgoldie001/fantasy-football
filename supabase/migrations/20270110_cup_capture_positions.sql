-- Record the pre-round league order in cup-only storage. The caller must
-- obtain p_kickoff from FPL and refuse to capture while earlier fixtures are
-- in progress or still to be played. Snapshots are frozen at kickoff.
create or replace function public.cup_v2_capture_positions(p_league uuid,p_round uuid,p_kickoff timestamptz,p_positions jsonb)
returns void language plpgsql security definer set search_path='' as $function$
declare r public.cup_v2_rounds%rowtype; c public.cup_v2_competitions%rowtype; item jsonb; total integer; seen integer;
begin
  select * into strict r from public.cup_v2_rounds where id=p_round for update;
  select * into strict c from public.cup_v2_competitions where id=r.competition_id;
  if c.league_id<>p_league or c.status<>'published' or r.tournament<>'knockout' or r.round_key not in ('opening','quarter','semi') or r.status not in ('draft','scheduled') then raise exception 'Round is not available for a position snapshot'; end if;
  if p_kickoff is null or p_kickoff<=now() or p_kickoff>now()+interval '48 hours' then raise exception 'Snapshot must be captured within 48 hours before kickoff'; end if;
  if jsonb_typeof(p_positions) is distinct from 'array' then raise exception 'Invalid position snapshot'; end if;
  select count(*) into total from public.cup_v2_entries where competition_id=c.id;
  if jsonb_array_length(p_positions)<>total then raise exception 'A position is required for every cup entry'; end if;
  select count(distinct (x->>'entryId')::uuid) into seen from jsonb_array_elements(p_positions) x;
  if seen<>total then raise exception 'Duplicate or missing cup entry'; end if;
  select count(distinct (x->>'position')::integer) into seen from jsonb_array_elements(p_positions) x;
  if seen<>total or exists(select 1 from jsonb_array_elements(p_positions) x where (x->>'position')::integer not between 1 and total or not exists(select 1 from public.cup_v2_entries e where e.competition_id=c.id and e.id=(x->>'entryId')::uuid)) then raise exception 'Invalid league position'; end if;
  delete from public.cup_v2_round_league_positions where competition_id=c.id and round_id=r.id;
  for item in select value from jsonb_array_elements(p_positions) loop
    insert into public.cup_v2_round_league_positions(competition_id,round_id,entry_id,league_position,captured_at) values(c.id,r.id,(item->>'entryId')::uuid,(item->>'position')::integer,now());
  end loop;
end $function$;
revoke all on function public.cup_v2_capture_positions(uuid,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.cup_v2_capture_positions(uuid,uuid,timestamptz,jsonb) to service_role;
