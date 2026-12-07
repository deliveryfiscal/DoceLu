do $migration$ declare src text;begin select pg_get_functiondef('public.doce_sync(text,text,jsonb)'::regprocedure) into src; if position('case action' in src)=0 then raise exception 'unexpected definition';end if;execute replace(src,'case action',$patch$case action
when 'track' then
select jsonb_build_object('orders',coalesce(jsonb_agg(jsonb_build_object('id',o->'id','status',o->'status','total',o->'total','type',o->'type','at',o->'at') order by pos),'[]'::jsonb)) into result
from doce_private.state s cross join lateral jsonb_array_elements_text(payload->'tokens') with ordinality t(token,pos)
cross join lateral jsonb_array_elements(s.data->'orders') o
where token ~ '^[a-f0-9-]{36}$' and o->>'who'='Site' and o->'id'=s.data->'seen'->('Site/'||token)->'id';
$patch$);end $migration$;
