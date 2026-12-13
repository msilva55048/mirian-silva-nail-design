import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const clientStart = source.indexOf('className="client-bottom-menu"');
const adminStart = source.indexOf('className="admin-bottom-menu"');
const clientMenu = source.slice(clientStart, source.indexOf('client-fixed-bottom-bar', clientStart));
const adminMenu = source.slice(adminStart, source.indexOf('<section className="admin-message-center"', adminStart));

test('cliente tem menu de protótipo e conserva os destinos anteriores', () => {
  assert.notEqual(clientStart, -1);
  assert.match(clientMenu, />Menu<\/button>/);
  assert.match(clientMenu, /aria-expanded=\{isClientMenuOpen\}/);
  assert.match(clientMenu, /aria-controls="client-navigation-options"/);
  assert.match(clientMenu, /onClick=\{\(\) => setIsClientMenuOpen\(\(open\) => !open\)\}/);
  assert.match(clientMenu, /onBlur=\{\(event\) => \{[\s\S]*?setIsClientMenuOpen\(false\)/);
  for (const label of ['Início', 'Agendar', 'Meu perfil', 'Meus horários', 'Indicação', 'Lista de espera']) assert.ok(clientMenu.includes(label), label);
  assert.match(clientMenu, /openClientAppointments\(\)/);
  assert.match(clientMenu, /setShowClientAccount\(true\)/);
  assert.match(clientMenu, /loadReferralSummary\(\)/);
  assert.match(source, /setClientAccountSection\(section\)/);
});

test('administradora tem menu próprio com todos os destinos e mesmo dispatcher', () => {
  assert.notEqual(adminStart, -1);
  assert.match(adminMenu, />Menu<\/button>/);
  assert.match(adminMenu, /aria-expanded=\{isAdminMenuOpen\}/);
  assert.match(adminMenu, /aria-controls="admin-navigation-options"/);
  assert.match(adminMenu, /onClick=\{\(\) => setIsAdminMenuOpen\(\(open\) => !open\)\}/);
  assert.match(adminMenu, /onBlur=\{\(event\) => \{[\s\S]*?setIsAdminMenuOpen\(false\)/);
  for (const label of ['Visão geral', 'Agendamentos', 'Agenda do dia', 'Novo agendamento', 'Lista de espera', 'Clientes', 'Financeiro', 'Configuração de horários', 'Configuração de serviços', 'Bloquear horários', 'Notificações']) {
    assert.ok(adminMenu.includes(label), label);
  }
  assert.match(adminMenu, /openAdminDashboardView\(view\)/);
  assert.doesNotMatch(clientMenu, /admin-navigation-options|Financeiro|Bloquear horários/);
  assert.doesNotMatch(adminMenu, /client-navigation-options|Indicação/);
});

test('visão geral e agendamentos preservam destinos distintos e os dados são derivados do sistema', () => {
  assert.match(source, /useState<\s*"overview"\s*\|/);
  assert.match(source, /overview: "Visão geral"/);
  assert.match(source, /month: "Agendamentos"/);
  assert.match(source, /adminView === "overview" \?\s*\(/);
  assert.match(source, /adminView === "month" \?\s*\(/);
  assert.match(source, /monthlyAgendaAppointments\.filter\(\(item\) => item\.appointment_date === date\)/);
  assert.match(source, /getAppointmentDateTime\(item\)\.getTime\(\) >= adminNow\.getTime\(\)/);
  assert.match(source, /agenda: "Agenda do dia"/);
});

test('ambos os menus fecham com Escape e clique externo e devolvem foco pelo teclado', () => {
  for (const [state, ref] of [['isClientMenuOpen', 'clientMenuTriggerRef'], ['isAdminMenuOpen', 'adminMenuTriggerRef']]) {
    assert.match(source, new RegExp(`if \\(event\\.key !== "Escape"\\)[\\s\\S]{0,100}set${state[0].toUpperCase()}${state.slice(1)}\\(false\\)[\\s\\S]{0,100}${ref}\\.current\\?\\.focus\\(\\)`));
    assert.match(source, new RegExp(`const closeOnOutsidePointer[\\s\\S]{0,500}set${state[0].toUpperCase()}${state.slice(1)}\\(false\\)[\\s\\S]{0,300}addEventListener\\("pointerdown"`));
  }
  assert.match(source, /aria-current=\{clientAccountSection === section \? "page" : undefined\}/);
  assert.match(source, /aria-current=\{adminView === view \? "page" : undefined\}/);
});

test('menus ficam no rodapé com foco visível e respeitam o viewport', () => {
  assert.match(source, /\.client-bottom-menu\s*\{[\s\S]*?position:\s*fixed[\s\S]*?bottom:\s*max\(18px, env\(safe-area-inset-bottom\)\)/);
  assert.match(source, /\.admin-bottom-menu\s*\{[^}]*position:\s*fixed[^}]*bottom:\s*max\(18px, env\(safe-area-inset-bottom\)\)/);
  assert.match(source, /\.client-bottom-menu__options\s*\{[^}]*max-height:[^}]*overflow:\s*auto/s);
  assert.match(source, /\.admin-bottom-menu__options\s*\{[^}]*max-height:[^}]*overflow:\s*auto/s);
  assert.match(source, /\.client-bottom-menu button:focus-visible/);
  assert.match(source, /\.admin-bottom-menu button:focus-visible/);
  assert.ok(source.indexOf('className="client-bottom-menu__trigger"') < source.indexOf('id="client-navigation-options"'), 'client trigger must precede choices in keyboard order');
  assert.ok(source.indexOf('className="admin-bottom-menu__trigger"') < source.indexOf('id="admin-navigation-options"'), 'admin trigger must precede choices in keyboard order');
  assert.match(source, /\.client-bottom-menu\s*\{[\s\S]*?flex-direction:\s*column-reverse/);
  assert.match(source, /\.admin-bottom-menu\s*\{[^}]*flex-direction:\s*column-reverse/);
  assert.match(source, /\.admin-bottom-menu\s*\{[^}]*left:\s*max\(20px, env\(safe-area-inset-left\)\)/);
});
