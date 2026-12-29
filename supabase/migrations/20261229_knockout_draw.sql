create table if not exists public.knockout_draws (
  league_id uuid not null references public.leagues(id) on delete cascade,
  season text not null,
  draw jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  primary key (league_id, season)
);

alter table public.knockout_draws enable row level security;
-- Only the server's service role accesses this table, after verifying the admin.
