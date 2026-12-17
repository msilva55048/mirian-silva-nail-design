create or replace function public.admin_transfer_appointment_to_client(
    p_appointment_id uuid,
    p_expected_client_id uuid,
    p_expected_date date,
    p_expected_time time without time zone,
    p_new_client_id uuid
)
returns public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
    v_appointment public.appointments%rowtype;
    v_recipient public.client_profiles%rowtype;
    v_now timestamp := timezone('America/Sao_Paulo', now());
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;
    if p_appointment_id is null or p_expected_date is null or p_expected_time is null or p_new_client_id is null then
        raise exception 'Selecione um agendamento e uma cliente.' using errcode = '22023';
    end if;

    select * into v_appointment
      from public.appointments
     where id = p_appointment_id
     for update;
    if not found then
        raise exception 'Agendamento não encontrado.' using errcode = 'P0002';
    end if;
    if v_appointment.client_id is distinct from p_expected_client_id
       or v_appointment.appointment_date is distinct from p_expected_date
       or v_appointment.start_time is distinct from p_expected_time then
        raise exception 'O agendamento mudou de cliente. Atualize a lista e tente novamente.' using errcode = '40001';
    end if;
    if v_appointment.client_id = p_new_client_id then
        raise exception 'Escolha uma cliente diferente da atual.' using errcode = '22023';
    end if;
    if v_appointment.status not in ('pending', 'confirmed')
       or (v_appointment.appointment_date::timestamp + v_appointment.start_time) <= v_now then
        raise exception 'Somente agendamentos futuros pendentes ou confirmados podem ser cedidos.' using errcode = '22023';
    end if;

    select * into v_recipient
      from public.client_profiles
     where id = p_new_client_id
     for share;
    if not found then
        raise exception 'O cadastro da cliente selecionada não foi encontrado.' using errcode = 'P0002';
    end if;
    if exists (
        select 1 from public.appointments a
         where a.client_id = p_new_client_id
           and a.status in ('pending', 'confirmed')
           and (a.appointment_date::timestamp + a.start_time) > v_now
    ) then
        raise exception 'A cliente selecionada já possui um agendamento futuro. Escolha um dos horários dela para fazer a troca.' using errcode = '22023';
    end if;

    update public.appointments
       set client_id = v_recipient.id,
           client_name = v_recipient.full_name,
           client_phone = v_recipient.phone,
           client_email = v_recipient.email,
           musical_taste = v_recipient.musical_taste,
           confirmation_sent_at = null,
           reminder_24h_sent_at = null,
           reminder_2h_sent_at = null,
           satisfaction_sent_at = null,
           cancellation_requested_at = null,
           cancellation_confirmed_at = null,
           cancellation_reason = null
     where id = v_appointment.id
     returning * into v_appointment;

    return v_appointment;
end;
$function$;

revoke all on function public.admin_transfer_appointment_to_client(uuid, uuid, date, time without time zone, uuid) from public, anon, authenticated;
grant execute on function public.admin_transfer_appointment_to_client(uuid, uuid, date, time without time zone, uuid) to authenticated;

