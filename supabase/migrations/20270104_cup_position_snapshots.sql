-- A Knock Out tie uses the league position frozen before that round starts.
-- If the snapshot was not recorded on time, progression must wait.
create table if not exists public.cup_v2_round_league_positions (
  competition_id uuid not null,
  round_id uuid not null,
  entry_id uuid not null,
  league_position integer not null check (league_position>0),
  captured_at timestamptz not null,
  foreign key (competition_id,round_id) references public.cup_v2_rounds(competition_id,id),
  foreign key (competition_id,entry_id) references public.cup_v2_entries(competition_id,id),
  primary key (round_id,entry_id),
  unique (round_id,league_position)
);
alter table public.cup_v2_round_league_positions enable row level security;
