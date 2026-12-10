-- Fictional-only data. The runner substitutes the three UUID placeholders
-- returned by the isolated local Auth admin API before applying this file.
\set ON_ERROR_STOP on

-- The isolated database contains a non-migration webhook trigger whose URL
-- targets the hosted production project. Keep every trigger enabled, but
-- temporarily designate each generated fixture owner as the local push admin
-- while creating its profile, and the generated admin while inserting test
-- appointments. This exercises normal trigger execution without creating an
-- appointment_push_events row or sending data to the hosted webhook. Keep the
-- generated admin selected during E2Es; the runner restores or removes this
-- row in its ownership-checked cleanup transaction.

INSERT INTO public.push_admin_config (singleton, admin_user_id)
VALUES (true, '__CLIENT_A_AUTH_ID__'::uuid)
ON CONFLICT (singleton) DO UPDATE SET admin_user_id=EXCLUDED.admin_user_id;

INSERT INTO public.admin_users (user_id)
VALUES ('__ADMIN_AUTH_ID__'::uuid)
ON CONFLICT (user_id) DO NOTHING;

-- Run fixture inserts under the generated administrator context. This allows
-- the isolated seed to include a historical completed appointment without
-- weakening the production trigger that rejects past client bookings.
SELECT set_config('request.jwt.claim.sub', '__ADMIN_AUTH_ID__', false);
SELECT set_config(
    'request.jwt.claims',
    json_build_object('sub', '__ADMIN_AUTH_ID__', 'role', 'authenticated')::text,
    false
);

UPDATE public.push_admin_config SET admin_user_id='__CLIENT_A_AUTH_ID__'::uuid WHERE singleton;
INSERT INTO public.client_profiles
    (id, full_name, phone, email, user_id, phone_digits, whatsapp_opt_in)
VALUES
    ('__CLIENT_A_AUTH_ID__', '__CLIENT_A_NAME__', '__CLIENT_A_PHONE__', '__CLIENT_A_EMAIL__', '__CLIENT_A_AUTH_ID__'::uuid, '__CLIENT_A_PHONE__', false);

UPDATE public.push_admin_config SET admin_user_id='__CLIENT_B_AUTH_ID__'::uuid WHERE singleton;
INSERT INTO public.client_profiles
    (id, full_name, phone, email, user_id, phone_digits, whatsapp_opt_in)
VALUES
    ('__CLIENT_B_AUTH_ID__', '__CLIENT_B_NAME__', '__CLIENT_B_PHONE__', '__CLIENT_B_EMAIL__', '__CLIENT_B_AUTH_ID__'::uuid, '__CLIENT_B_PHONE__', false);

-- Fully synthetic clinical content used only by explicitly scoped anamnesis E2Es.
INSERT INTO public.client_anamnesis
    (client_id,birth_date,referral,pregnant,diabetes,bariatric,chemotherapy,thyroid,nail_biting,allergies,mycosis,continuous_medication,cleaning_products,profession,work_schedule)
VALUES
    ('__CLIENT_A_AUTH_ID__'::uuid,'1995-02-03','INDICAÇÃO FICTÍCIA HOMOLOGAÇÃO','NÃO FICTÍCIO','NÃO FICTÍCIO','NÃO FICTÍCIO','NÃO FICTÍCIO','NÃO FICTÍCIO','NÃO FICTÍCIO','ALERGIA FICTÍCIA TESTE','NÃO FICTÍCIO','MEDICAÇÃO FICTÍCIA TESTE','PRODUTO FICTÍCIO TESTE','PROFISSÃO FICTÍCIA TESTE','ROTINA FICTÍCIA TESTE');

UPDATE public.push_admin_config SET admin_user_id='__ADMIN_AUTH_ID__'::uuid WHERE singleton;

__CLIENT_DATA_QUALITY_PROFILE_SQL__

INSERT INTO public.services (id, name, description, duration_minutes, price_cents, is_active, display_order)
VALUES (__FIXTURE_SERVICE_ID__, '__FIXTURE_SERVICE_NAME__', 'Mirian AI fixture __FIXTURE_RUN_ID__', 60, 7000, true, 999)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    duration_minutes = EXCLUDED.duration_minutes,
    price_cents = EXCLUDED.price_cents,
    is_active = true,
    display_order = EXCLUDED.display_order;

INSERT INTO public.appointments
    (id, client_name, client_phone, client_email, service_name, appointment_date, start_time, duration_minutes, status, client_id, price_cents, original_price_cents, is_paid)
VALUES
    ('__APPOINTMENT_ID_1__', '__CLIENT_A_NAME__', '__CLIENT_A_PHONE__', '__CLIENT_A_EMAIL__', '__FIXTURE_SERVICE_NAME__', '2026-11-30', '10:00', 60, 'completed', '__CLIENT_A_AUTH_ID__', 7000, 7000, true),
    ('__APPOINTMENT_ID_2__', '__CLIENT_A_NAME__', '__CLIENT_A_PHONE__', '__CLIENT_A_EMAIL__', '__FIXTURE_SERVICE_NAME__', (timezone('America/Sao_Paulo', now())::date + 1), '10:00', 60, 'pending', '__CLIENT_A_AUTH_ID__', 7000, 7000, false)
    __FINANCE_APPOINTMENT_ROW__
    __CONTEXTUAL_CORRECTION_APPOINTMENT_ROW__
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.client_notifications
    (id, client_id, type, title, message, data, dedupe_key)
VALUES
    ('__NOTIFICATION_ID__', '__CLIENT_A_AUTH_ID__', 'homologation', 'Aviso ficticio', 'Notificacao sintetica de teste local.', '{}'::jsonb, '__FIXTURE_DEDUPE_KEY__')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.client_referrals
    (id, referrer_client_id, referred_client_id, referral_code, status)
VALUES
    ('__REFERRAL_ID__', '__CLIENT_A_AUTH_ID__', '__CLIENT_B_AUTH_ID__', '__FIXTURE_REFERRAL_CODE__', 'pending')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waiting_list
    (id, client_id, preferred_date, preferred_time, preferred_dates, preferred_times)
VALUES
    ('__WAITING_LIST_ID__', '__CLIENT_A_AUTH_ID__', '2026-12-08', '11:00', ARRAY['2026-12-08'::date], ARRAY['11:00'::time])
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waiting_list_requests
    (id, client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at)
VALUES
    ('__WAITING_REQUEST_ID__', '__CLIENT_A_AUTH_ID__', __FIXTURE_SERVICE_ID__, '__FIXTURE_SERVICE_NAME__', '2026-12-08', '2026-12-07', '2026-12-13', 'client', 'active', '2027-01-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

UPDATE public.push_admin_config SET admin_user_id='__ADMIN_AUTH_ID__'::uuid WHERE singleton;


