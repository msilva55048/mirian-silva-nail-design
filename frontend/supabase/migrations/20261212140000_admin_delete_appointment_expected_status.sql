-- Require the confirmation's observed appointment status to still match.
begin;

create or replace function public.admin_delete_appointment(
    p_appointment_id uuid,
    p_expected_status text default null
)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_temp'
set row_security to off
as $$
declare
    v_current_status text;
begin
    if not public.is_mirian_admin() then
        raise exception 'Acesso administrativo não autorizado.'
            using errcode = '42501';
    end if;

    select a.status
      into v_current_status
      from public.appointments as a
     where a.id = p_appointment_id
       for update;

    if not found then
        raise exception 'Agendamento não encontrado.'
            using errcode = 'P0002';
    end if;

    if p_expected_status is not null
       and v_current_status is distinct from p_expected_status then
        raise exception 'O status do agendamento mudou; consulte os dados atuais antes de excluir.'
            using errcode = '40001';
    end if;

    delete from public.appointments as a
     where a.id = p_appointment_id
       and a.status = v_current_status;

    return found;
end;
$$;

revoke all on function public.admin_delete_appointment(uuid, text) from public, anon;
grant execute on function public.admin_delete_appointment(uuid, text) to authenticated;

commit;
