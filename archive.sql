-- Histórico, crescimento e limitação de tentativas de entrada.
-- Aplicar uma vez, depois de tracking.sql e rev.sql. Não altera dados
-- existentes: cria tabelas novas e reescreve public.doce_sync preservando o
-- hash do segredo já configurado.
begin;
create table if not exists doce_private.orders_archive(
  id int primary key,
  at timestamptz not null,
  paid timestamptz,
  status text not null,
  phone text,
  token text,
  data jsonb not null
);
create index if not exists orders_archive_at on doce_private.orders_archive(at);
create index if not exists orders_archive_paid on doce_private.orders_archive(paid);
create index if not exists orders_archive_phone on doce_private.orders_archive(phone);
create unique index if not exists orders_archive_token on doce_private.orders_archive(token);
create table if not exists doce_private.log_archive(
  seq bigserial primary key,
  at timestamptz not null,
  data jsonb not null
);
create index if not exists log_archive_at on doce_private.log_archive(at);
create table if not exists doce_private.cash_archive(
  seq bigserial primary key,
  at timestamptz not null,
  closed timestamptz,
  who text,
  data jsonb not null
);
create index if not exists cash_archive_at on doce_private.cash_archive(at);
create index if not exists cash_archive_closed on doce_private.cash_archive(closed);
create table if not exists doce_private.login_attempts(
  k text primary key,
  fails int not null,
  first timestamptz not null,
  locked_until timestamptz
);
alter table doce_private.orders_archive enable row level security;
alter table doce_private.log_archive enable row level security;
alter table doce_private.cash_archive enable row level security;
alter table doce_private.login_attempts enable row level security;
revoke all on doce_private.orders_archive, doce_private.log_archive,
  doce_private.cash_archive, doce_private.login_attempts
  from public, anon, authenticated;

do $migration$
declare src text; h text;
begin
select pg_get_functiondef('public.doce_sync(text,text,jsonb)'::regprocedure) into src;
h := substring(src from '''([0-9a-f]{64})''');
if h is null then raise exception 'hash not found'; end if;
execute format($fn$
create or replace function public.doce_sync(secret text, action text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $body$
declare result jsonb; item jsonb; n int; lim int; t0 timestamptz; t1 timestamptz;
begin
if encode(sha256(convert_to(coalesce(secret,''),'UTF8')),'hex') <> %L then raise exception 'denied'; end if;
case action
when 'rev' then
  select jsonb_build_object('rev', data->'rev') into result from doce_private.state where id=1;
when 'track' then
  select jsonb_build_object('orders', coalesce(jsonb_agg(x order by pos), '[]'::jsonb)) into result from (
    select t.pos, jsonb_build_object('id',o->'id','status',o->'status','total',o->'total','type',o->'type','at',o->'at') x
    from doce_private.state s
    cross join lateral jsonb_array_elements_text(payload->'tokens') with ordinality t(token,pos)
    cross join lateral jsonb_array_elements(s.data->'orders') o
    where t.token ~ '^[a-f0-9-]{36}$' and o->>'who'='Site' and o->'id'=s.data->'seen'->('Site/'||t.token)->'id'
    union all
    select t.pos, jsonb_build_object('id',a.data->'id','status',a.data->'status','total',a.data->'total','type',a.data->'type','at',a.data->'at')
    from jsonb_array_elements_text(payload->'tokens') with ordinality t(token,pos)
    join doce_private.orders_archive a on a.token = t.token
    where t.token ~ '^[a-f0-9-]{36}$'
  ) q;
when 'menu' then
  select jsonb_build_object('shop',data->'shop','products',data->'products','rev',data->'rev','orders','[]'::jsonb,'clients','[]'::jsonb,'cash','[]'::jsonb,'log','[]'::jsonb) into result from doce_private.state where id=1;
when 'read' then
  select data into result from doce_private.state where id=1;
when 'write','setup' then
  if action='setup' then
    delete from doce_private.primeiro_acesso where codigo=payload->>'code';
    if not found then raise exception 'denied'; end if;
  end if;
  update doce_private.state set data=payload->'state' where id=1 and (data->>'rev')::bigint=(payload->>'rev')::bigint;
  if not found then raise exception 'conflict'; end if;
  -- Itens movidos para o histórico na mesma transação da gravação.
  insert into doce_private.orders_archive(id,at,paid,status,phone,token,data)
    select (x->>'id')::int, (x->>'at')::timestamptz, (x->>'paid')::timestamptz, x->>'status', x->>'phone', x->>'token', x->'data'
    from jsonb_array_elements(coalesce(payload->'archive'->'orders','[]'::jsonb)) x;
  insert into doce_private.log_archive(at,data)
    select (x->>'at')::timestamptz, x->'data' from jsonb_array_elements(coalesce(payload->'archive'->'log','[]'::jsonb)) x;
  insert into doce_private.cash_archive(at,closed,who,data)
    select (x->>'at')::timestamptz, (x->>'closed')::timestamptz, x->>'who', x->'data' from jsonb_array_elements(coalesce(payload->'archive'->'cash','[]'::jsonb)) x;
  result='true';
when 'history' then
  if payload ? 'phone' then
    select jsonb_build_object('orders', coalesce(jsonb_agg(data order by id), '[]'::jsonb), 'cash', '[]'::jsonb, 'log', '[]'::jsonb) into result
    from (select id, data from doce_private.orders_archive where phone = payload->>'phone' order by id desc limit 200) q;
  else
    t0 := (payload->>'from')::timestamptz; t1 := (payload->>'to')::timestamptz;
    if t1 - t0 > interval '401 days' then raise exception 'denied'; end if;
    select jsonb_build_object(
      'orders', coalesce((select jsonb_agg(data order by id) from doce_private.orders_archive
                 where (at >= t0 and at < t1) or (paid >= t0 and paid < t1)), '[]'::jsonb),
      'cash', coalesce((select jsonb_agg(data order by at) from doce_private.cash_archive
                 where ((at >= t0 and at < t1) or (closed >= t0 and closed < t1))
                   and (payload->>'cash' = '*' or who = payload->>'cash')), '[]'::jsonb),
      'log', case when coalesce((payload->>'log')::boolean, false)
                  then coalesce((select jsonb_agg(data order by seq) from doce_private.log_archive where at >= t0 and at < t1), '[]'::jsonb)
                  else '[]'::jsonb end
    ) into result;
  end if;
when 'login_check' then
  select jsonb_build_object('locked', count(*) > 0,
    'retry', coalesce(round(extract(epoch from max(locked_until) - now()) * 1000), 0))
  into result from doce_private.login_attempts
  where k in (select jsonb_array_elements_text(payload->'keys')) and locked_until > now();
when 'login_fail' then
  delete from doce_private.login_attempts
   where first < now() - interval '1 day' and (locked_until is null or locked_until < now());
  for item in select * from jsonb_array_elements(payload->'keys') loop
    lim := least(greatest(coalesce((item->>'max')::int, 5), 1), 1000);
    insert into doce_private.login_attempts as a(k, fails, first)
      values (left(item->>'k', 200), 1, now())
      on conflict (k) do update set
        fails = case when a.first < now() - interval '15 minutes' then 1 else a.fails + 1 end,
        first = case when a.first < now() - interval '15 minutes' then now() else a.first end
      returning a.fails into n;
    if n >= lim then
      update doce_private.login_attempts a set locked_until = now() + interval '15 minutes'
       where a.k = left(item->>'k', 200);
    end if;
  end loop;
  result='true';
when 'login_ok' then
  delete from doce_private.login_attempts a where a.k in (select jsonb_array_elements_text(payload->'keys'));
  result='true';
when 'photo' then
  insert into doce_private.photos values((payload->>'id')::uuid, payload->>'image'); result='true';
when 'image' then
  select to_jsonb(image) into result from doce_private.photos where id=(payload->>'id')::uuid;
else raise exception 'denied';
end case;
return result;
end $body$;
$fn$, h);
end $migration$;
revoke all on function public.doce_sync(text,text,jsonb) from public, authenticated;
grant execute on function public.doce_sync(text,text,jsonb) to anon;
commit;
