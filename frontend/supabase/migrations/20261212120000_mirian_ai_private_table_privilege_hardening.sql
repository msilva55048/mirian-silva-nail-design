-- RLS does not apply to TRUNCATE and does not prevent table-level trigger or
-- privilege changes. These ledgers are accessed through the authenticated
-- Edge function; clients need only the explicitly granted row operations.
revoke all privileges on table public.mirian_ai_pending_actions
  from public, anon, authenticated;
grant select, insert, delete on table public.mirian_ai_pending_actions
  to authenticated;

revoke all privileges on table public.mirian_ai_operation_logs
  from public, anon, authenticated;
grant select, insert on table public.mirian_ai_operation_logs
  to authenticated;

-- The identity sequence is used implicitly by authenticated INSERTs. Remove
-- default Supabase sequence control from anon and limit clients to nextval.
revoke all privileges on sequence public.mirian_ai_operation_logs_id_seq
  from public, anon, authenticated;
grant usage on sequence public.mirian_ai_operation_logs_id_seq
  to authenticated;
