import {type PublicSiteModel} from "../hooks/usePublicSite";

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
                <img src="/logo-mirian.png?v=3" alt="Mirian Silva Nail Design" />
                <div>
                    <strong>Mirian Silva Nail Design</strong>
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
                    🔔{unreadClientNotificationCount > 0 && <span className="client-notification-badge">{unreadClientNotificationCount > 9 ? "9+" : unreadClientNotificationCount}</span>}
                </button>
              </div>
            </div>
            <nav className="client-account-nav" aria-label="Área da cliente" onClickCapture={leaveOpenScreen}>
                <button
                    className={isClientHomeVisible ? "is-active" : ""}
                    type="button"
                    onClick={() => {
                        closeClientAccountModal();
                    }}
                >
                    <span aria-hidden="true">⌂</span>Início
                </button>
                {(["appointments", "profile", "waitlist", "referral"] as const).map((section) => (
                    <button
                        key={section}
                        className={!isClientHomeVisible && clientAccountSection === section ? "is-active" : ""}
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
                        <span aria-hidden="true">{section === "appointments" ? "▣" : section === "referral" ? "♡" : "●"}</span>
                        {section === "profile" ? "Meu perfil" : section === "appointments" ? "Meus agendamentos" : section === "waitlist" ? "Lista de espera" : "Indicar"}
                    </button>
                ))}
            </nav>
            {clientPushError && <p className="client-push-hint">{clientPushError}</p>}
            {showIosPushGuide && <div className="client-modal-backdrop"><section className="client-modal" role="dialog" aria-modal="true"><button className="client-modal__close" type="button" onClick={() => setShowIosPushGuide(false)}>×</button><span className="client-modal__eyebrow">Ative as notificações no iPhone</span><h2>Adicione este site à Tela de Início</h2><p>Toque em Compartilhar → Adicionar à Tela de Início. Depois abra pelo novo ícone e toque novamente no sino.</p><button type="button" className="booking-modal__button primary-action" onClick={() => setShowIosPushGuide(false)}>Entendi</button></section></div>}
        </header>
    );
}
