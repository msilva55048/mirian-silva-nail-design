import {type PublicSiteModel} from "../hooks/usePublicSite";
import {MenuIcon} from "./MenuIcon";

const MENU = [
    {section: "appointments", label: "Agenda", fullName: "Meus agendamentos"},
    {section: "profile", label: "Perfil", fullName: "Meu perfil"},
    {section: "waitlist", label: "Espera", fullName: "Lista de espera"},
    {section: "referral", label: "Indicar", fullName: "Indicar"},
] as const;

/** Topo e navegação da área da cliente. */
export function ClientHeader({site}: {site: PublicSiteModel}) {
    const {
        clientAccountSection, clientProfile, clientPushError, closeClientAccountModal, isClientHomeVisible,
        bookingStep, closeBooking, closeClientProfileEditor, loadReferralSummary, openClientAppointments, setClientAccountSection, setClientHomeActive,
        setShowClientAccount, setShowIosPushGuide, showClientProfileEditor, showIosPushGuide, unreadClientNotificationCount,
    } = site;

    // Tocar no menu sai da tela que estiver aberta antes de ir para a outra.
    function leaveOpenScreen() {
        if (bookingStep !== 1) closeBooking();
        if (showClientProfileEditor) closeClientProfileEditor();
    }

    return (
        <header className="client-logged-header">
            <div className="client-logged-header__top">
              <div className="client-logged-header__brand">
                <img src="/logo-mirian.png?v=3" alt="Mirian Silva Nail Designer" />
                <div>
                    <strong>Mirian Silva Nail Designer</strong>
                    <span>Olá, {clientProfile?.full_name.split(/\s+/)[0]}</span>
                </div>
              </div>

              <div className="client-logged-header__actions" onClickCapture={leaveOpenScreen}>
                <button
                    className="client-push-bell"
                    type="button"
                    onClick={() => {
                        setClientHomeActive(false);
                        setClientAccountSection("notifications");
                        setShowClientAccount(true);
                        void loadReferralSummary();
                    }}
                    aria-label="Notificações"
                    title="Notificações"
                >
                    <MenuIcon name="bell" />{unreadClientNotificationCount > 0 && <span className="client-notification-badge">{unreadClientNotificationCount > 9 ? "9+" : unreadClientNotificationCount}</span>}
                </button>
              </div>
            </div>
            <nav className="client-account-nav" aria-label="Área da cliente" onClickCapture={leaveOpenScreen}>
                <button
                    className={isClientHomeVisible ? "is-active" : ""}
                    aria-current={isClientHomeVisible ? "page" : undefined}
                    type="button"
                    onClick={() => {
                        closeClientAccountModal();
                    }}
                >
                    <MenuIcon name="home"/>Início
                </button>
                {MENU.map(({section, label, fullName}) => {
                    const isCurrent = !isClientHomeVisible && clientAccountSection === section;
                    return <button
                        key={section}
                        className={isCurrent ? "is-active" : ""}
                        aria-current={isCurrent ? "page" : undefined}
                        aria-label={fullName}
                        type="button"
                        onClick={() => {
                            setClientHomeActive(false);
                            if (section === "appointments") {
                                openClientAppointments();
                                return;
                            }
                            setClientAccountSection(section);
                            if (section === "profile") {
                                setShowClientAccount(false);
                                return;
                            }
                            setShowClientAccount(true);
                            if (section === "referral") void loadReferralSummary();
                        }}
                    >
                        <MenuIcon name={section}/>{label}
                    </button>;
                })}
            </nav>
            {clientPushError && <p className="client-push-hint">{clientPushError}</p>}
            {showIosPushGuide && <div className="client-modal-backdrop"><section className="client-modal" role="dialog" aria-modal="true"><button className="client-modal__close" type="button" onClick={() => setShowIosPushGuide(false)}>×</button><span className="client-modal__eyebrow">Ative as notificações no iPhone</span><h2>Adicione este site à Tela de Início</h2><p>Toque em Compartilhar → Adicionar à Tela de Início. Depois abra pelo novo ícone e toque novamente no sino.</p><button type="button" className="booking-modal__button primary-action" onClick={() => setShowIosPushGuide(false)}>Entendi</button></section></div>}
        </header>
    );
}
