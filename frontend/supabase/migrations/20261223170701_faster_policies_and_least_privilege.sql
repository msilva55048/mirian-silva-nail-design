-- 1) Velocidade: a conferência de acesso passa a rodar uma vez por consulta, e não uma vez por linha.
--    As regras de quem pode ver ou alterar continuam as mesmas.
alter policy "Administrador pode consultar próprio cadastro" on public.admin_users using ((user_id = (select auth.uid())));
alter policy "Admin pode atualizar envios de mensagens" on public.appointment_message_dispatches using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Admin pode excluir registros de mensagens" on public.appointment_message_dispatches using ((select public.is_admin()));
alter policy "Admin pode registrar envios de mensagens" on public.appointment_message_dispatches with check ((select public.is_admin()));
alter policy "Admin pode visualizar envios de mensagens" on public.appointment_message_dispatches using ((select public.is_admin()));
alter policy "Administradora gerencia todos os agendamentos" on public.appointments using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Cliente visualiza os próprios agendamentos" on public.appointments using ((client_id = (select auth.uid())));
alter policy mirian_admin_delete_appointments on public.appointments using ((select public.is_mirian_admin()));
alter policy mirian_admin_insert_appointments on public.appointments with check ((select public.is_mirian_admin()));
alter policy mirian_admin_select_appointments on public.appointments using ((select public.is_mirian_admin()));
alter policy mirian_admin_update_appointments on public.appointments using ((select public.is_mirian_admin())) with check ((select public.is_mirian_admin()));
alter policy "Somente ADM gerencia fechamentos" on public.business_closures using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Somente ADM gerencia horários" on public.business_hours using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Administradora gerencia fichas de anamnese" on public.client_anamnesis using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy client_notifications_select_own on public.client_notifications using ((client_id = (select cp.id from public.client_profiles cp where cp.user_id = (select auth.uid()) limit 1)));
alter policy "ADM gerencia perfis de clientes" on public.client_profiles using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy mirian_ai_knowledge_admin_write on public.mirian_ai_knowledge_chunks using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy mirian_ai_knowledge_read_scoped on public.mirian_ai_knowledge_chunks using (((audience = 'public'::text) or ((audience = 'client'::text) and ((select auth.uid()) is not null)) or ((audience = 'admin'::text) and (select public.is_admin()))));
alter policy mirian_ai_operation_logs_insert_own on public.mirian_ai_operation_logs with check ((actor_user_id = (select auth.uid())));
alter policy mirian_ai_operation_logs_select_scoped on public.mirian_ai_operation_logs using (((actor_user_id = (select auth.uid())) or (select public.is_admin())));
alter policy mirian_ai_pending_actions_select_own on public.mirian_ai_pending_actions using ((owner_user_id = (select auth.uid())));
alter policy "ADM gerencia fotos das unhas" on public.nail_record_photos using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "ADM gerencia registros das unhas" on public.nail_records using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "ADM gerencia horários excepcionais" on public.schedule_time_overrides using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "ADM gerencia serviços" on public.services using ((select public.is_admin())) with check ((select public.is_admin()));
alter policy "Public can read active services" on public.services using (((is_active = true) or ((select auth.role()) = 'authenticated'::text)));

-- 2) Visitante sem login nunca grava direto em tabela; ninguém do site precisa esvaziar tabelas.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke insert, update, delete on public.admin_users from authenticated;
alter default privileges for role postgres in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;

-- 3) Fotos das unhas: só imagens, até 15 MB.
update storage.buckets set file_size_limit = 15728640, allowed_mime_types = array['image/*'] where id = 'nail-records';

-- 4) Avisos instantâneos: as telas já escutavam estas tabelas, mas elas não estavam ligadas.
--    Cada pessoa só recebe o que as regras de acesso já permitem ver.
alter publication supabase_realtime add table public.appointments, public.client_profiles, public.schedule_blocks, public.waiting_list_requests;

-- 5) Histórico técnico das tarefas automáticas: guarda 7 dias.
select cron.schedule('limpar-historico-tarefas', '40 7 * * *', $$delete from cron.job_run_details where start_time < now() - interval '7 days'$$);
