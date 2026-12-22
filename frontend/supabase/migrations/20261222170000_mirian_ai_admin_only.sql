-- Decisão do proprietário (22/12/2026): a Mirian AI é exclusiva da administradora.
-- A Edge Function já recusa clientes; aqui o banco recusa também, mesmo em chamada direta.
begin;

create or replace function public.start_mirian_ai_command(p_command_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_admin boolean;
    v_inserted integer;
begin
    if v_user_id is null or p_command_id is null then
        raise exception 'authentication required';
    end if;
    v_admin := coalesce(public.is_admin(), false);
    if not v_admin then
        raise exception 'admin access required' using errcode = '42501';
    end if;
    update public.mirian_ai_command_runs
       set status = 'timed_out', finished_at = now()
     where status = 'running' and expires_at <= now();
    delete from public.mirian_ai_command_runs
     where status <> 'running' and started_at < now() - interval '30 days';
    insert into public.mirian_ai_command_runs (command_id, owner_user_id, is_admin)
    values (p_command_id, v_user_id, v_admin)
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then
        if exists (select 1 from public.mirian_ai_command_runs
                   where owner_user_id = v_user_id and is_admin and status = 'running') then
            return jsonb_build_object('allowed', false, 'reason', 'administrator_command_already_running');
        end if;
        return jsonb_build_object('allowed', false, 'reason', 'command_id_already_used');
    end if;
    return jsonb_build_object('allowed', true, 'administrator', v_admin,
        'command_id', p_command_id, 'expires_at', now() + interval '60 seconds');
end;
$$;

revoke all on function public.start_mirian_ai_command(uuid) from public, anon;
grant execute on function public.start_mirian_ai_command(uuid) to authenticated;

-- A base de conhecimento só é lida pela assistente.
drop policy if exists mirian_ai_knowledge_read_scoped on public.mirian_ai_knowledge_chunks;
create policy mirian_ai_knowledge_read_scoped
    on public.mirian_ai_knowledge_chunks
    for select to authenticated
    using (public.is_admin());

drop policy if exists mirian_ai_operation_logs_insert_own on public.mirian_ai_operation_logs;
create policy mirian_ai_operation_logs_insert_own
    on public.mirian_ai_operation_logs
    for insert to authenticated
    with check (actor_user_id = auth.uid() and public.is_admin());

commit;
