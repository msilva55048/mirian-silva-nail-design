import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const admin = fs.readFileSync(new URL('../src/features/admin/SharedWaitlist.tsx', import.meta.url), 'utf8');
const readOnlyExpiryMigration = fs.readFileSync(new URL('../supabase/migrations/20260925130000_fix_admin_waitlist_read_only.sql', import.meta.url), 'utf8');

test('cliente usa RPCs compartilhadas e calendário útil', () => {
  assert.match(app, /create_my_waitlist_request/);
  assert.match(app, /get_my_waitlist_requests/);
  assert.match(app, /cancel_my_waitlist_request/);
  assert.match(app, /ServicePicker/);
  assert.doesNotMatch(app, /clientWaitlistServices\.map\(\(waitlistService, index\)/);
  assert.match(app, /clientWaitlistServices/);
  assert.match(app, /client-month-calendar/);
  assert.match(app, /service-card__button/);
  assert.match(app, /admin-manual-booking__content[\s\S]*<ServicePicker/);
  assert.doesNotMatch(app, /className="admin-manual-booking__service"/);
});

test('Admin usa as mesmas solicitações e RPCs administrativas', () => {
  assert.match(admin, /admin_list_waitlist_requests/);
  assert.match(admin, /admin_list_waitlist_requests", \{p_include_history: false\}/);
  assert.match(admin, /admin_create_waitlist_request/);
  assert.match(admin, /admin_cancel_waitlist_request/);
  assert.match(admin, /waiting_list_requests/);
  assert.match(admin, /admin-manual-form/);
  assert.match(admin, /admin-manual-month-calendar/);
  assert.match(admin, /const \[formOpen, setFormOpen\] = useState\(false\)/);
  assert.match(admin, /aria-expanded=\{formOpen\}/);
  assert.match(admin, /Não há solicitações ativas na lista de espera/);
});

test('RPC administrativa oculta expiradas sem atualizar o histórico durante a leitura', () => {
  assert.doesNotMatch(readOnlyExpiryMigration, /\b(update|delete|insert)\b/i);
  assert.match(readOnlyExpiryMigration, /r\.status = 'active'/);
  assert.match(readOnlyExpiryMigration, /r\.week_end >= \(now\(\) at time zone 'America\/Sao_Paulo'\)::date/);
});

test('cards do Admin seguem o layout legível da lista da cliente', () => {
  assert.match(admin, /shared-waitlist-request-card/);
  assert.match(admin, /shared-waitlist-request-card__client/);
  assert.match(admin, /Serviço: \{request\.service_name_snapshot\}/);
  assert.match(admin, /Data: \{new Date\(\`\$\{request\.selected_date\}T12:00:00\`\)/);
  assert.match(admin, /Semana:/);
  assert.match(admin, /Na lista de espera/);
  assert.match(admin, /shared-waitlist-request-card__actions/);
  assert.doesNotMatch(admin, /<strong>\{profile\?\.full_name[^<]*<span>\{profile\?\.phone/);
  assert.match(admin, /background:var\(--color-primary-action\)/);
  assert.match(admin, /min-height:44px/);
  assert.match(admin, /align-items:center;justify-content:center/);
  assert.match(admin, /border-radius:10px/);
});

test('seção antiga foi removida e nenhum push/claim é criado', () => {
  assert.doesNotMatch(admin, /Registros antigos|legacyEntries|shared-waitlist-legacy/);
  assert.doesNotMatch(admin, /claim_waitlist_opportunity|client-web-push|notificationclick/);
  assert.match(admin, /selectedClient/);
  assert.match(admin, /CLIENTE SELECIONADA/);
  assert.match(admin, /clearSelectedClient/);
  assert.match(admin, /!selectedClient \?/);
  assert.match(admin, /p_client_id: selectedClient\.id/);
  assert.match(admin, /onPointerDown/);
  assert.match(admin, /shared-waitlist-submit/);
});
