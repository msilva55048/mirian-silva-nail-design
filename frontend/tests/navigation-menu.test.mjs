import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const visual = fs.readFileSync(new URL('../src/prototype-redesign.css', import.meta.url), 'utf8');
const clientStart = source.indexOf('className="client-bottom-menu"');
const adminStart = source.indexOf('className="admin-bottom-menu"');
const clientMenu = source.slice(clientStart, source.indexOf('client-fixed-bottom-bar', clientStart));
const adminMenu = source.slice(adminStart, source.indexOf('{adminView === "overview" && <section className="admin-message-center"', adminStart));

test('cliente mantém os destinos existentes e perfil separado', () => {
  assert.notEqual(clientStart, -1);
  assert.match(clientMenu, />Menu<\/button>/);
  assert.match(clientMenu, /aria-expanded=\{isClientMenuOpen\}/);
  for (const label of ['Início', 'Agendar', 'Meu perfil', 'Meus horários', 'Indicação', 'Lista de espera']) assert.ok(clientMenu.includes(label), label);
  assert.match(clientMenu, /openClientAppointments\(\)/);
  assert.match(clientMenu, /loadReferralSummary\(\)/);
});

test('ADM usa destinos do protótipo sem item Agenda do dia nem opções de cliente', () => {
  assert.notEqual(adminStart, -1);
  for (const label of ['Visão geral', 'Agendamentos', 'Novo agendamento', 'Clientes', 'Financeiro', 'Serviços', 'Horários', 'Bloqueios', 'Lista de espera']) assert.ok(adminMenu.includes(label), label);
  assert.doesNotMatch(adminMenu, /\["agenda", "Agenda do dia"\]/);
  assert.doesNotMatch(adminMenu, /Notificações/);
  assert.match(adminMenu, /openAdminDashboardView\(view\)/);
  assert.match(source, /onClick=\{\(\) => \{ openAdminDashboardView\("agenda"\); setAgendaDate\(date\); \}\}/);
  assert.doesNotMatch(clientMenu, /admin-navigation-options|Financeiro|Bloqueios/);
  assert.doesNotMatch(adminMenu, /client-navigation-options|Indicação/);
});

test('mensagens WhatsApp permanecem no overview e agenda abre pelo calendário', () => {
  assert.match(source, /adminView === "overview" && <section className="admin-message-center"/);
  assert.match(source, /agenda: "Agenda do dia"/);
  assert.match(source, /openAdminDashboardView\("agenda"\); setAgendaDate\(date\)/);
  assert.match(source, /monthlyAgendaAppointments\.filter\(\(item\) => item\.appointment_date === date\)/);
});

test('menus acessíveis fecham por Escape/clique externo e viram navegação lateral responsiva', () => {
  for (const [state, ref] of [['isClientMenuOpen', 'clientMenuTriggerRef'], ['isAdminMenuOpen', 'adminMenuTriggerRef']]) {
    assert.match(source, new RegExp(`if \\(event\\.key !== "Escape"\\)[\\s\\S]{0,100}set${state[0].toUpperCase()}${state.slice(1)}\\(false\\)[\\s\\S]{0,100}${ref}\\.current\\?\\.focus\\(\\)`));
    assert.match(source, new RegExp(`const closeOnOutsidePointer[\\s\\S]{0,500}set${state[0].toUpperCase()}${state.slice(1)}\\(false\\)[\\s\\S]{0,300}addEventListener\\("pointerdown"`));
  }
  assert.match(source, /aria-current=\{adminView === view \? "page" : undefined\}/);
  assert.match(visual, /\.client-desktop-sidebar, \.admin-desktop-sidebar\s*\{[\s\S]*?position:\s*fixed/);
  assert.match(visual, /@media \(max-width: 700px\)[\s\S]*?\.client-bottom-menu, \.admin-bottom-menu\s*\{[\s\S]*?top:\s*50%[\s\S]*?left:\s*0/);
  assert.match(visual, /\.client-bottom-menu__options, \.admin-bottom-menu__options\s*\{[\s\S]*?right:\s*auto[\s\S]*?left:\s*0/);
  assert.match(visual, /\.client-bottom-menu button:focus-visible/);
  assert.match(visual, /\.admin-bottom-menu button:focus-visible/);
});
