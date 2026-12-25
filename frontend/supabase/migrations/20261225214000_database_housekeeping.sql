-- Arrumação do banco apontada pelos alertas do Supabase. Não muda dados nem regras.

-- Índice repetido: a restrição referral_rewards_referral_id_key já garante o mesmo.
drop index if exists public.referral_rewards_one_per_referral_uidx;

-- search_path fixo nas funções que ainda não tinham.
alter function public.waitlist_week_start(date) set search_path = public, pg_temp;
alter function public.waitlist_date_is_closed(date) set search_path = public, pg_temp;

-- Funções de gatilho não precisam ser chamáveis pela API; o gatilho continua disparando.
revoke execute on function public.handle_new_client() from public, anon, authenticated;
revoke execute on function public.bump_waitlist_release_version() from public, anon, authenticated;
revoke execute on function public.validate_client_anchor_boundaries() from public, anon, authenticated;
revoke execute on function public.capture_client_maintenance_completion() from public, anon, authenticated;
revoke execute on function public.capture_client_referral_notification() from public, anon, authenticated;
revoke execute on function public.capture_waitlist_client_notification() from public, anon, authenticated;
revoke execute on function public.queue_client_notification_push() from public, anon, authenticated;
revoke execute on function public.record_deleted_booking_holiday_block() from public, anon, authenticated;

-- Índices para as chaves estrangeiras.
create index if not exists client_push_subscriptions_user_id_idx on public.client_push_subscriptions (user_id);
create index if not exists client_push_reminders_client_id_idx on public.client_push_reminders (client_id);
create index if not exists mirian_ai_neuron_reservations_command_id_idx on public.mirian_ai_neuron_reservations (command_id);
create index if not exists waiting_list_requests_service_id_idx on public.waiting_list_requests (service_id);
create index if not exists waitlist_opportunities_service_id_idx on public.waitlist_opportunities (service_id);
create index if not exists waitlist_opportunities_claimed_by_client_id_idx on public.waitlist_opportunities (claimed_by_client_id);
create index if not exists waitlist_push_dispatches_subscription_id_idx on public.waitlist_push_dispatches (subscription_id);
create index if not exists client_password_reset_audit_admin_user_id_idx on public.client_password_reset_audit (admin_user_id);
create index if not exists client_password_reset_audit_client_user_id_idx on public.client_password_reset_audit (client_user_id);
create index if not exists client_password_reset_audit_client_profile_id_idx on public.client_password_reset_audit (client_profile_id);
create index if not exists admin_push_subscriptions_admin_user_id_idx on public.admin_push_subscriptions (admin_user_id);
create index if not exists client_maintenance_reminders_client_id_idx on public.client_maintenance_reminders (client_id);
create index if not exists appointment_push_dispatches_subscription_id_idx on public.appointment_push_dispatches (subscription_id);
create index if not exists client_notification_push_dispatches_subscription_id_idx on public.client_notification_push_dispatches (subscription_id);
create index if not exists client_notification_push_dispatches_client_id_idx on public.client_notification_push_dispatches (client_id);
create index if not exists mirian_ai_neuron_reservations_usage_date_idx on public.mirian_ai_neuron_reservations (usage_date);
