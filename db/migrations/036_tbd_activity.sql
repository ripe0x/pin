-- Keep the original mint recipient and the price at the time of each sale.
create table if not exists tbd_sepolia_activity (
  project text not null, height bigint not null, seq int not null, at_time bigint not null,
  tx text not null, kind text not null, recipient text, copies numeric(78,0) not null,
  amount numeric(78,0) not null, token text, note_id bigint,
  primary key (project,height,seq)
);
create index if not exists tbd_by_recipient on tbd_sepolia_activity(recipient,project);
create index if not exists tbd_by_holder on tbd_sepolia_copies(holder,project);
delete from tbd_sepolia_cursor where lower(factory) = '0xb80e364f66938e315e2f124d2bbf140d8c0c59a7';
-- Only the notification worker manages addresses. Email addresses never appear in public campaign history.
create schema if not exists tbd_private;
revoke all on schema tbd_private from public;
create table if not exists tbd_private.subscriptions (
  project text not null, email text not null, token text unique not null,
  requested timestamptz not null default now(), confirmed boolean not null default false,
  since bigint not null, reminded bigint not null default 0, primary key(project,email)
);
create table if not exists tbd_sepolia_deadlines(project text primary key, deadline bigint not null);
