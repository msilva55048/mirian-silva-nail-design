import {type AdminPanelModel} from "../hooks/useAdminPanel";

const MENU = [
    {view: "agenda", label: "Agenda", title: "Agendamentos", icon: <><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></>},
    {view: "new", label: "Novo", title: "Novo agendamento", icon: <><circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/></>},
    {view: "clients", label: "Clientes", title: "Clientes", icon: <><circle cx="12" cy="8" r="3.8"/><path d="M5 20c1-4.5 13-4.5 14 0"/></>},
    {view: "finance", label: "Financeiro", title: "Financeiro", icon: <><rect x="3.5" y="6" width="17" height="12" rx="3"/><circle cx="12" cy="12" r="2.8"/></>},
    {view: "schedule", label: "Horários", title: "Configuração de horários", icon: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></>},
    {view: "blocks", label: "Bloqueios", title: "Bloquear horários", icon: <><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></>},
    {view: "waiting", label: "Espera", title: "Lista de espera", icon: <path d="M7 3h10M7 21h10M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9"/>},
    {view: "settings", label: "Serviços", title: "Configuração de serviços", icon: <><path d="M5 7h14M5 17h14"/><circle cx="9" cy="7" r="2.4"/><circle cx="15" cy="17" r="2.4"/></>},
] as const;

/** Topo e navegação do painel. */
export function AdminHeader({admin}: {admin: AdminPanelModel}) {
    const {
        adminNotificationsTriggerRef, adminPushState, adminView, handleLogout, isUpdatingAdminPush,
        openAdminDashboardView, openAdminNotifications,
    } = admin;

    return (
        <section className="admin-dashboard-shell" aria-label="Painel e navegação administrativa">
        <header className="admin-header">
            <div><h1>Painel da Mirian</h1><p>Gerencie os agendamentos recebidos pelo site.</p></div>
            <div className="admin-header__actions">
                {/* Abre a assistente, que mora fora do painel; o botão flutuante fica escondido aqui. */}
                <button className="admin-secondary-button" type="button" onClick={() => document.querySelector<HTMLButtonElement>(".mirian-ai-launcher")?.click()}>Mirian IA</button>
                <div className="admin-push-control">
                    <button
                        ref={adminNotificationsTriggerRef}
                        className={`admin-secondary-button admin-push-button${adminPushState === "enabled" ? " is-push-enabled" : ""}`}
                        type="button"
                        onClick={() => { openAdminDashboardView("notifications"); openAdminNotifications(); }}
                        aria-label="Abrir Central de Notificações"
                        title={adminPushState === "enabled" ? "Notificações ADM ativadas — abrir Central de Notificações" : "Abrir Central de Notificações"}
                        aria-busy={adminPushState === "loading" || isUpdatingAdminPush}
                        aria-current={adminView === "notifications" ? "page" : undefined}
                    >
                        {adminPushState === "loading" ? "…" : adminPushState === "blocked" || adminPushState === "unsupported" || adminPushState === "configuration-error" ? "🔕" : "🔔"}
                    </button>
                </div>
                <button className="admin-secondary-button" type="button" onClick={handleLogout}>Sair</button>
            </div>
        </header>

        <nav className="admin-dashboard-cards admin-dashboard-nav" aria-label="Navegação do painel administrativo">
            {MENU.map(({view, label, title, icon}) => (
                <button key={view} className={`admin-dashboard-card${adminView === view ? " is-active" : ""}`} type="button" aria-label={title} onClick={() => openAdminDashboardView(view)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">{icon}</svg><strong>{label}</strong>
                </button>
            ))}
        </nav>
        </section>
    );
}
