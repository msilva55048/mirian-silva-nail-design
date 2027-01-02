import {useAdminPanel} from "./hooks/useAdminPanel";
import {
    adminAgendaMonthSameSizeStyles,
    adminMatchedCalendarAndWeekStyles,
    adminSevenDaysOnlyStyles,
} from "./styles/adminCalendarStyles";
import {adminClientScheduledMetricStyles} from "./styles/adminClientMetricStyles";
import {adminEditDateTimeStyles} from "./styles/adminEditDateTimeStyles";
import {adminEnhancementStyles} from "./styles/adminEnhancementStyles";
import {adminServiceManagerStyles} from "./styles/adminServiceManagerStyles";
import {adminStyles} from "./styles/adminStyles";
import {AdminHeader} from "./views/AdminHeader";
import {AdminNotificationsView} from "./views/AdminNotificationsView";
import {AgendaView} from "./views/AgendaView";
import {BlocksView} from "./views/BlocksView";
import {ClientEditorFlow} from "./views/ClientEditorFlow";
import {ClientHistoryFlow} from "./views/ClientHistoryFlow";
import {ClientsView} from "./views/ClientsView";
import {FinanceView} from "./views/FinanceView";
import {MonthView} from "./views/MonthView";
import {NewAppointmentView} from "./views/NewAppointmentView";
import {PasswordResetFlow} from "./views/PasswordResetFlow";
import {ScheduleConfigView} from "./views/ScheduleConfigView";
import {ServiceSettingsView} from "./views/ServiceSettingsView";

export function AdminPanel() {
    const admin = useAdminPanel();
    const {
        adminView, appointmentToRestore, email, handleLogin, isAuthenticated, isCheckingSession, isLoadingHistory, isLoggingIn,
        isRestoringAppointment, isSelectedAppointmentEditorInline, loginError, panelError, panelSuccess,
        password, passwordResetClient, passwordResetError, passwordResetSuccess,
        renderSelectedAppointmentEditor, restoreCancelledAppointment, scrollAdminToTop,
        selectedAdminAppointment, setAppointmentToRestore, setEmail, setPassword, setPasswordResetError,
        showAdminBackToTop,
    } = admin;

    if (isCheckingSession) {
        return <main className="admin-page"><style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style><div className="admin-login"><div className="admin-loading">Verificando acesso...</div></div></main>;
    }

    if (!isAuthenticated) {
        return (
            <main className="admin-page">
                <style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style>
                <div className="admin-login">
                    <form className="admin-login__card" onSubmit={handleLogin}>
                        <div className="admin-login__brand"><img className="admin-login__logo" src="/logo-mirian.png?v=3" alt="Logo Mirian Silva Nail Designer"/><div><strong>Mirian Silva</strong><span>Painel administrativo</span></div></div>
                        <h1>Acesso da Mirian</h1>
                        <p>Entre com o e-mail e a senha cadastrados no Supabase.</p>
                        {loginError && <p className="admin-login__error">{loginError}</p>}
                        <div className="admin-field"><label htmlFor="admin-email">E-mail</label><input id="admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required/></div>
                        <div className="admin-field"><label htmlFor="admin-password">Senha</label><input id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required/></div>
                        <button className="admin-primary-button" type="submit" disabled={isLoggingIn}>{isLoggingIn ? "Entrando..." : "Entrar no painel"}</button>
                    </form>
                </div>
            </main>
        );
    }

    return (
        <main className="admin-page">
            <style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style>
            <section className="admin-panel">
                <AdminHeader admin={admin}/>

                <div
                    id="admin-active-content"
                    className="admin-active-content-anchor"
                    aria-hidden="true"
                />

                <AgendaView admin={admin}/>


                {panelError && <p className="admin-panel__error">{panelError}</p>}
                {panelSuccess && <p className="admin-panel__success">{panelSuccess}</p>}

                {isLoadingHistory && !["agenda", "week", "settings"].includes(adminView) ? (
                    <div className="admin-loading">Carregando...</div>
                ) : adminView === "notifications" ? (
                    <AdminNotificationsView admin={admin}/>
                ) : adminView === "month" ? (
                    <MonthView admin={admin}/>
                ) : adminView === "finance" ? (
                    <FinanceView admin={admin}/>
                ) : adminView === "schedule" ? (
                    <ScheduleConfigView admin={admin}/>
                ) : adminView === "settings" ? (
                    <ServiceSettingsView admin={admin}/>
                ) : adminView === "clients" ? (
                    <ClientsView admin={admin}/>
                ) : adminView === "new" || adminView === "waiting" ? (
                    <NewAppointmentView admin={admin}/>
                ) : adminView === "blocks" ? (
                    <BlocksView admin={admin}/>
                ) : null}

                {showAdminBackToTop && (
                    <button
                        className="admin-back-to-top"
                        type="button"
                        onClick={scrollAdminToTop}
                        aria-label="Voltar ao topo do painel"
                        title="Voltar ao topo"
                    >
                        ↑
                    </button>
                )}

                {selectedAdminAppointment && !isSelectedAppointmentEditorInline && renderSelectedAppointmentEditor()}
                {passwordResetSuccess && <div className="admin-password-reset__toast" role="status">{passwordResetSuccess}</div>}
                {passwordResetError && !passwordResetClient && <div className="admin-password-reset__toast" role="alert">{passwordResetError}<button type="button" onClick={() => setPasswordResetError("")}>×</button></div>}
                <PasswordResetFlow admin={admin}/>

                <ClientHistoryFlow admin={admin}/>

                {appointmentToRestore && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !isRestoringAppointment) setAppointmentToRestore(null); }}>
                        <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="restore-appointment-title">
                            <div className="admin-modal__header"><div><h2 id="restore-appointment-title">Restaurar atendimento?</h2><p>Este atendimento foi cancelado. Deseja restaurá-lo como realizado?</p></div><button className="admin-modal__close" type="button" disabled={isRestoringAppointment} onClick={() => setAppointmentToRestore(null)}>×</button></div>
                            <div className="admin-modal__body"><p>Ele voltará a contar no histórico, nos indicadores e no financeiro conforme as regras normais de um atendimento realizado.</p><div className="admin-modal__actions"><button className="close" type="button" disabled={isRestoringAppointment} onClick={() => setAppointmentToRestore(null)}>Cancelar</button><button className="admin-primary-button" type="button" disabled={isRestoringAppointment} onClick={() => void restoreCancelledAppointment()}>{isRestoringAppointment ? "Restaurando..." : "Restaurar como realizado"}</button></div></div>
                        </section>
                    </div>
                )}

                <ClientEditorFlow admin={admin}/>
            </section>
        </main>
    );
}
