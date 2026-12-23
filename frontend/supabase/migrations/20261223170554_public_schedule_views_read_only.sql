-- As listas públicas da agenda servem só para leitura. Antes, a permissão padrão
-- deixava visitantes alterarem e apagarem agendamentos e bloqueios por elas.
revoke insert, update, delete, truncate, references, trigger
    on public.occupied_appointments, public.client_schedule_blocks
    from public, anon, authenticated;
