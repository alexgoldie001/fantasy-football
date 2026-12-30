-- Independent cup refresh lock; never touches the league refresh or scores.
create table if not exists public.cup_v2_refresh_control (
  competition_id uuid primary key references public.cup_v2_competitions(id),
  next_allowed_at timestamptz not null default '-infinity',
  locked_until timestamptz not null default '-infinity',
  lock_token uuid
);
alter table public.cup_v2_refresh_control enable row level security;

create or replace function public.cup_v2_claim_refresh(p_league uuid,p_competition uuid,p_token uuid)
returns boolean language plpgsql security definer set search_path='' as $function$
declare changed integer;
begin
  if p_token is null or not exists(select 1 from public.cup_v2_competitions where id=p_competition and league_id=p_league and status='published') then raise exception 'Cup competition unavailable'; end if;
  insert into public.cup_v2_refresh_control(competition_id) values(p_competition) on conflict do nothing;
  update public.cup_v2_refresh_control set next_allowed_at=now()+interval '1 minute',locked_until=now()+interval '3 minutes',lock_token=p_token
    where competition_id=p_competition and next_allowed_at<=now() and locked_until<=now();
  get diagnostics changed=row_count;
  return changed=1;
end $function$;
revoke all on function public.cup_v2_claim_refresh(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_claim_refresh(uuid,uuid,uuid) to service_role;

create or replace function public.cup_v2_finish_refresh(p_league uuid,p_competition uuid,p_token uuid)
returns void language plpgsql security definer set search_path='' as $function$
begin
  if not exists(select 1 from public.cup_v2_competitions where id=p_competition and league_id=p_league and status='published') then raise exception 'Cup competition unavailable'; end if;
  update public.cup_v2_refresh_control set locked_until='-infinity',lock_token=null where competition_id=p_competition and lock_token=p_token;
end $function$;
revoke all on function public.cup_v2_finish_refresh(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cup_v2_finish_refresh(uuid,uuid,uuid) to service_role;
