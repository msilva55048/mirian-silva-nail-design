-- Trocar o serviço de um agendamento pelo painel passa a trocar também o valor,
-- mantendo o desconto de indicação que já estiver aplicado.
-- A função é alterada a partir da definição atual do banco, sem reescrever o resto dela.
do $migration$
declare
    v_definition text := pg_get_functiondef('public.admin_reschedule_appointment(uuid,text,date,time without time zone,text,text,text,text,text,date,time without time zone,integer,text)'::regprocedure);
    v_anchor constant text := 'service_name = btrim(p_service_name),';
    v_price constant text := '(select s.price_cents from public.services s where s.name = btrim(p_service_name) order by s.is_active desc, s.id limit 1)';
begin
    if position(v_anchor in v_definition) = 0 then
        raise exception 'admin_reschedule_appointment não tem o trecho esperado.';
    end if;
    if position('price_cents = case' in v_definition) > 0 then
        return;
    end if;
    execute replace(v_definition, v_anchor, v_anchor || format($set$
           price_cents = case when a.service_name is distinct from btrim(p_service_name)
               then coalesce(round(%1$s * (100 - coalesce(a.referral_discount_percent, 0))::numeric / 100)::integer, a.price_cents)
               else a.price_cents end,
           original_price_cents = case when a.service_name is distinct from btrim(p_service_name) and a.original_price_cents is not null
               then coalesce(%1$s, a.original_price_cents)
               else a.original_price_cents end,$set$, v_price));
end;
$migration$;
