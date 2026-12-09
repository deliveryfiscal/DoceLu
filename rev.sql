-- Ação leve "rev" em public.doce_sync: retorna somente a revisão atual.
-- Aplicar uma vez, depois de tracking.sql. Não altera dados.
do $migration$ declare src text;begin select pg_get_functiondef('public.doce_sync(text,text,jsonb)'::regprocedure) into src; if position('case action' in src)=0 then raise exception 'unexpected definition';end if; if position('when ''rev''' in src)>0 then return;end if;execute replace(src,'case action',$patch$case action
when 'rev' then select jsonb_build_object('rev',data->'rev') into result from doce_private.state where id=1;
$patch$);end $migration$;
