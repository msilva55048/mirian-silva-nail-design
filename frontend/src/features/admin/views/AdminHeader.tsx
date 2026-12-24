import {type AdminPanelModel} from "../hooks/useAdminPanel";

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
            <button className={`admin-dashboard-card${adminView === "agenda" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("agenda")}><span aria-hidden="true">▣</span><strong>Agendamentos</strong></button>
            <button className={`admin-dashboard-card${adminView === "schedule" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("schedule")}><span aria-hidden="true">◷</span><strong>Configuração de horários</strong></button>
            <button className={`admin-dashboard-card${adminView === "new" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("new")}><span aria-hidden="true">＋</span><strong>Novo agendamento</strong></button>
            <button className={`admin-dashboard-card${adminView === "blocks" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("blocks")}><span aria-hidden="true">▧</span><strong>Bloquear horários</strong></button>
            <button className={`admin-dashboard-card${adminView === "clients" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("clients")}><span aria-hidden="true">♙</span><strong>Clientes</strong></button>
            <button className={`admin-dashboard-card${adminView === "finance" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("finance")}><span aria-hidden="true">R$</span><strong>Financeiro</strong></button>
            <button className={`admin-dashboard-card${adminView === "waiting" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("waiting")}><span aria-hidden="true">≋</span><strong>Lista de espera</strong></button>
            <button className={`admin-dashboard-card${adminView === "settings" ? " is-active" : ""}`} type="button" onClick={() => openAdminDashboardView("settings")}><span aria-hidden="true">⚙</span><strong>Configuração de serviços</strong></button>
        </nav>
        </section>
    );
}
