import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {appSource} from "./support/appSource.mjs";

const app = appSource;
const admin = fs.readFileSync(new URL('../src/features/admin/SharedWaitlist.tsx', import.meta.url), 'utf8');
const selectedCard = fs.readFileSync(new URL('../src/features/admin/SelectedClientCard.tsx', import.meta.url), 'utf8');
const waitlistCss = fs.readFileSync(new URL('../src/features/admin/waitingList.css', import.meta.url), 'utf8');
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
  assert.doesNotMatch(admin, /from\("waiting_list_requests"\)/);
  assert.match(admin, /admin-waiting-list__form-card/);
  assert.match(admin, /admin-manual-month-calendar/);
});

test('RPC administrativa oculta expiradas sem atualizar o histórico durante a leitura', () => {
  assert.doesNotMatch(readOnlyExpiryMigration, /\b(update|delete|insert)\b/i);
  assert.match(readOnlyExpiryMigration, /r\.status = 'active'/);
  assert.match(readOnlyExpiryMigration, /r\.week_end >= \(now\(\) at time zone 'America\/Sao_Paulo'\)::date/);
});

test('cards do Admin seguem o layout legível da lista da cliente', () => {
  assert.match(admin, /<article className="admin-waiting-list__request"/);
  assert.match(admin, /<h5>\{profile\?\.full_name \?\? "Cliente"\}<\/h5>/);
  assert.match(admin, /admin-waiting-list__service">\{request\.service_name_snapshot\}/);
  assert.match(admin, /\{formatWeek\(request\.selected_date\)\}/);
  assert.match(admin, /admin-waiting-list__status">Aguardando/);
  assert.match(admin, /admin-waiting-list__request-actions/);
  assert.doesNotMatch(admin, /<strong>\{profile\?\.full_name[^<]*<span>\{profile\?\.phone/);
  assert.match(waitlistCss, /admin-waiting-list__request-actions button \{[^}]*min-height: 38px/);
});

test('seção antiga foi removida e nenhum push/claim é criado', () => {
  assert.doesNotMatch(admin, /Registros antigos|legacyEntries|shared-waitlist-legacy/);
  assert.doesNotMatch(admin, /claim_waitlist_opportunity|client-web-push|notificationclick/);
  assert.match(admin, /selectedClient/);
  assert.match(admin, /<SelectedClientCard name=\{selectedClient\.name\}/);
  assert.match(admin, /onChange=\{\(\) => \{setSelectedClient\(null\); setClientQuery\(""\);\}\}/);
  assert.match(selectedCard, /Cliente selecionada/);
  assert.match(selectedCard, /onClick=\{onChange\}>Trocar/);
  assert.match(admin, /!selectedClient \?/);
  assert.match(admin, /p_client_id: selectedClient\.id/);
  assert.match(admin, /onPointerDown/);
  assert.match(admin, /disabled=\{saving \|\| !selectedClient \|\| !serviceId \|\| !selectedDate \|\| !selectedTimes\.length\}/);
});
