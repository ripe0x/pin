-- Finalized Sepolia history only. Live prices and ownership are checked onchain.
create table if not exists tbd_sepolia_cursor (
  factory text primary key, height bigint not null
);
create table if not exists tbd_sepolia_projects (
  project text primary key, factory text not null
);
create table if not exists tbd_sepolia_copies (
  project text not null, token text not null, holder text not null,
  primary key(project, token)
);
create index if not exists tbd_sepolia_by_holder on tbd_sepolia_copies(project, holder);
create table if not exists tbd_sepolia_notes (
  project text not null, id bigint not null, posted timestamptz not null,
  body text not null, media text not null, primary key(project, id)
);
