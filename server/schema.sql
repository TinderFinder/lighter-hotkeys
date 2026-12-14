-- Lighter Hotkeys leaderboard. Own schema, not exposed to the REST API: only the "lh" edge function reads / writes it.
create schema if not exists lighter;
revoke all on schema lighter from anon, authenticated, public;

create table if not exists lighter.players (
  account_index bigint primary key,
  pseudo text not null,
  key_hash text not null,                 -- sha256 of the secret the extension keeps (proves it is the same player)
  joined_at timestamptz not null default now(),
  start_from timestamptz not null default 'epoch',   -- "repartir de zéro": trades before this are ignored
  trades jsonb not null default '[]',
  sessions jsonb not null default '[]',
  stats jsonb not null default '{}',
  verified jsonb not null default '{}',   -- PnL read from Lighter (public), to check the declared trades
  updated_at timestamptz not null default now()
);
create unique index if not exists players_pseudo_ci on lighter.players (lower(pseudo));
alter table lighter.players enable row level security;  -- no policy: nobody but the service role / function
revoke all on all tables in schema lighter from anon, authenticated, public;
