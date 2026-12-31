alter table tbd_sepolia_projects add column if not exists artist text;
alter table tbd_sepolia_projects add column if not exists pending_artist text;
create index if not exists tbd_by_artist on tbd_sepolia_projects(artist);
create index if not exists tbd_by_pending_artist on tbd_sepolia_projects(pending_artist);
create table if not exists tbd_sepolia_claims (
  project text not null, tx text not null, log_index int not null,
  amount numeric(78,0) not null, primary key(project, tx, log_index)
);
-- Replay the opt-in rehearsal index once to backfill artist changes and claims.
-- Existing transfers, notes and claims are idempotent.
delete from tbd_sepolia_cursor where lower(factory) = '0xb80e364f66938e315e2f124d2bbf140d8c0c59a7';
