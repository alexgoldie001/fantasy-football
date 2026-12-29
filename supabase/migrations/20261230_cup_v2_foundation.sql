-- Future 2026/27 cup storage. This is an additive foundation only: it does not
-- create a competition, publish fixtures, or modify the old cup tables.
-- All access is through trusted server code until league-scoped RLS policies
-- and the live competition workflow have been implemented and reviewed.

create table if not exists public.cup_v2_competitions (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues(id),
  season text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  unique (league_id, season)
);

create table if not exists public.cup_v2_groups (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.cup_v2_competitions(id),
  name text not null,
  sort_order integer not null check (sort_order > 0),
  unique (competition_id, name),
  unique (competition_id, sort_order),
  unique (competition_id, id)
);

create table if not exists public.cup_v2_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.cup_v2_competitions(id),
  group_id uuid not null,
  squad_id uuid not null references public.squads(id),
  seed integer not null check (seed > 0),
  foreign key (competition_id, group_id) references public.cup_v2_groups(competition_id, id),
  unique (competition_id, squad_id),
  unique (competition_id, seed),
  unique (competition_id, id)
);

-- One shared group round covers all groups. Knock Out has independent rounds.
create table if not exists public.cup_v2_rounds (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.cup_v2_competitions(id),
  tournament text not null check (tournament in ('group_cups', 'knockout')),
  round_key text not null,
  round_order integer not null check (round_order > 0),
  fpl_gameweek integer check (fpl_gameweek between 1 and 38),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'in_progress', 'complete')),
  revision integer not null default 1 check (revision > 0),
  unique (competition_id, tournament, round_key),
  unique (competition_id, tournament, round_order),
  unique (competition_id, id)
);

-- Explicit FPL fixture IDs make a round's scoring membership unambiguous,
-- even if an FPL gameweek contains extra or rearranged matches.
create table if not exists public.cup_v2_round_fpl_fixtures (
  competition_id uuid not null,
  round_id uuid not null,
  fpl_fixture_id integer not null check (fpl_fixture_id > 0),
  included_at timestamptz not null default now(),
  foreign key (competition_id, round_id) references public.cup_v2_rounds(competition_id, id),
  primary key (round_id, fpl_fixture_id)
);

create table if not exists public.cup_v2_matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.cup_v2_competitions(id),
  round_id uuid not null,
  group_id uuid,
  match_number integer not null check (match_number > 0),
  home_entry_id uuid,
  away_entry_id uuid,
  -- Labels support a known finalist and a still-undecided playoff winner.
  home_placeholder text,
  away_placeholder text,
  winner_entry_id uuid,
  status text not null default 'pending' check (status in ('pending', 'ready', 'in_progress', 'complete')),
  foreign key (competition_id, round_id) references public.cup_v2_rounds(competition_id, id),
  foreign key (competition_id, group_id) references public.cup_v2_groups(competition_id, id),
  foreign key (competition_id, home_entry_id) references public.cup_v2_entries(competition_id, id),
  foreign key (competition_id, away_entry_id) references public.cup_v2_entries(competition_id, id),
  foreign key (competition_id, winner_entry_id) references public.cup_v2_entries(competition_id, id),
  check (home_entry_id is null or away_entry_id is null or home_entry_id <> away_entry_id),
  check (winner_entry_id is null or winner_entry_id = home_entry_id or winner_entry_id = away_entry_id),
  unique (competition_id, id)
);

-- Group matches and knockout matches each have a stable identity within a round.
create unique index if not exists cup_v2_match_group_number on public.cup_v2_matches(round_id, group_id, match_number) where group_id is not null;
create unique index if not exists cup_v2_match_knockout_number on public.cup_v2_matches(round_id, match_number) where group_id is null;

-- Append-only score snapshots make later stat corrections traceable.
create table if not exists public.cup_v2_score_snapshots (
  id bigint generated always as identity primary key,
  competition_id uuid not null,
  match_id uuid not null,
  home_points integer not null,
  away_points integer not null,
  source text not null,
  recorded_at timestamptz not null default now(),
  foreign key (competition_id, match_id) references public.cup_v2_matches(competition_id, id)
);

create table if not exists public.cup_v2_audit_log (
  id bigint generated always as identity primary key,
  competition_id uuid not null references public.cup_v2_competitions(id),
  actor_id uuid references auth.users(id),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists cup_v2_score_snapshots_match_time on public.cup_v2_score_snapshots(match_id, recorded_at desc, id desc);
create index if not exists cup_v2_audit_competition_time on public.cup_v2_audit_log(competition_id, created_at desc);

alter table public.cup_v2_competitions enable row level security;
alter table public.cup_v2_groups enable row level security;
alter table public.cup_v2_entries enable row level security;
alter table public.cup_v2_rounds enable row level security;
alter table public.cup_v2_round_fpl_fixtures enable row level security;
alter table public.cup_v2_matches enable row level security;
alter table public.cup_v2_score_snapshots enable row level security;
alter table public.cup_v2_audit_log enable row level security;
