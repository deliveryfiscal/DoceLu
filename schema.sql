begin;
create schema doce_private;
revoke all on schema doce_private from public,anon,authenticated;
create table doce_private.state(id int primary key check(id=1), data jsonb);
insert into doce_private.state values(1,null);
alter table doce_private.state enable row level security;
revoke all on doce_private.state from public,anon,authenticated;
commit;
