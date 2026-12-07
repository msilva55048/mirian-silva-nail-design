-- Fictional-only data. The runner substitutes the three UUID placeholders
-- returned by the isolated local Auth admin API before applying this file.
\set ON_ERROR_STOP on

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

INSERT INTO public.client_profiles
    (id, full_name, phone, email, user_id, phone_digits, whatsapp_opt_in)
VALUES
    ('__CLIENT_A_AUTH_ID__', 'Cliente Fictícia Aurora', '00000000001', 'cliente-aurora@mirian-ai-homolog.invalid', '__CLIENT_A_AUTH_ID__'::uuid, '00000000001', false),
    ('__CLIENT_B_AUTH_ID__', 'Cliente Ficticia Brisa', '00000000002', 'cliente-brisa@mirian-ai-homolog.invalid', '__CLIENT_B_AUTH_ID__'::uuid, '00000000002', false)
ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    user_id = EXCLUDED.user_id,
    phone_digits = EXCLUDED.phone_digits,
    whatsapp_opt_in = false;

INSERT INTO public.services (id, name, description, duration_minutes, price_cents, is_active, display_order)
VALUES (990001, 'Serviço Fictício de Homologação', 'Registro sintético para testes locais.', 60, 7000, true, 999)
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
    ('20000000-0000-4000-8000-000000000001', 'Cliente Fictícia Aurora', '00000000001', 'cliente-aurora@mirian-ai-homolog.invalid', 'Serviço Fictício de Homologação', '2026-11-30', '10:00', 60, 'completed', '__CLIENT_A_AUTH_ID__', 7000, 7000, true),
    ('20000000-0000-4000-8000-000000000002', 'Cliente Fictícia Aurora', '00000000001', 'cliente-aurora@mirian-ai-homolog.invalid', 'Serviço Fictício de Homologação', (timezone('America/Sao_Paulo', now())::date + 1), '10:00', 60, 'pending', '__CLIENT_A_AUTH_ID__', 7000, 7000, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.client_notifications
    (id, client_id, type, title, message, data, dedupe_key)
VALUES
    ('30000000-0000-4000-8000-000000000001', '__CLIENT_A_AUTH_ID__', 'homologation', 'Aviso ficticio', 'Notificacao sintetica de teste local.', '{}'::jsonb, 'mirian-ai-homologation-fixture')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.client_referrals
    (id, referrer_client_id, referred_client_id, referral_code, status)
VALUES
    ('40000000-0000-4000-8000-000000000001', '__CLIENT_A_AUTH_ID__', '__CLIENT_B_AUTH_ID__', 'HOMOLOGACAO01', 'pending')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waiting_list
    (id, client_id, preferred_date, preferred_time, preferred_dates, preferred_times)
VALUES
    ('50000000-0000-4000-8000-000000000001', '__CLIENT_A_AUTH_ID__', '2026-12-08', '11:00', ARRAY['2026-12-08'::date], ARRAY['11:00'::time])
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.waiting_list_requests
    (id, client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at)
VALUES
    ('60000000-0000-4000-8000-000000000001', '__CLIENT_A_AUTH_ID__', 990001, 'Serviço Fictício de Homologação', '2026-12-08', '2026-12-07', '2026-12-13', 'client', 'active', '2027-01-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;


