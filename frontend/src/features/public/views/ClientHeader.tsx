import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Topo e navegação da área da cliente. */
export function ClientHeader({site}: {site: PublicSiteModel}) {
    const {
        activeReferrals, clientAccountSection, clientNotifications, clientProfile, clientPushError,
        clientPushState, closeClientAccountModal, isClientHomeVisible, loadReferralSummary,
        markAllClientNotificationsRead, openClientAppointments, openClientNotification, setClientAccountSection,
        setClientHomeActive, setShowClientAccount, setShowClientNotifications, setShowIosPushGuide,
        showClientNotifications, showIosPushGuide, toggleClientPush, unreadClientNotificationCount,
    } = site;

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

              <div className="client-logged-header__actions">
                <button
                    className="client-push-bell"
                    type="button"
                    onClick={() => setShowClientNotifications(true)}
                    aria-label="Notificações"
                    title="Notificações"
                >
                    🔔{unreadClientNotificationCount > 0 && <span className="client-notification-badge">{unreadClientNotificationCount > 9 ? "9+" : unreadClientNotificationCount}</span>}
                </button>
              </div>
            </div>
            <nav className="client-account-nav" aria-label="Área da cliente">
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
            {showClientNotifications && <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowClientNotifications(false); }}><section className="client-modal client-notifications-modal" role="dialog" aria-modal="true" aria-labelledby="client-notifications-title"><button className="client-modal__close" type="button" onClick={() => setShowClientNotifications(false)}>×</button><div className="client-notifications-modal__header"><div><span className="client-modal__eyebrow">Central de notificações</span><h2 id="client-notifications-title">Notificações</h2></div>{unreadClientNotificationCount > 0 && <button type="button" onClick={() => void markAllClientNotificationsRead()}>Marcar todas como lidas</button>}</div><div className="client-notification-push-control"><div className="client-notification-push-control__copy"><strong>Ativar notificações</strong><span>{clientPushState === "active" ? "Notificações ativadas" : clientPushState === "loading" ? "Verificando status..." : clientPushState === "ios-home-screen" ? "Adicione à Tela de Início para ativar" : "Notificações desativadas"}</span></div><button type="button" role="switch" aria-checked={clientPushState === "active"} aria-label={clientPushState === "active" ? "Desativar notificações" : "Ativar notificações"} className={`client-notification-push-toggle${clientPushState === "active" ? " is-active" : ""}`} disabled={clientPushState === "loading"} onClick={() => void toggleClientPush()} /></div>{clientPushError && <p className="client-push-hint" role="status">{clientPushError}</p>}<section className="referral-state-card"><span className="client-modal__eyebrow">Indicações</span><h3>Acompanhe suas indicações e seus descontos.</h3>{activeReferrals.length ? activeReferrals.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><strong>{referral.referred_name}</strong><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; desconto pendente de regularização.</small>)}</article>) : <p>Você não possui indicações ativas para resgatar desconto no momento. Compartilhe seu link de indicação e acompanhe por aqui o status das suas amigas indicadas.</p>}</section><div className="client-notifications-list">{clientNotifications.length ? clientNotifications.map((notification) => <button key={notification.id} type="button" className={`client-notification-item${notification.read_at ? "" : " is-unread"}`} onClick={() => openClientNotification(notification)}><strong>{notification.title}</strong><p>{notification.message}</p><small>{new Date(notification.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</small></button>) : <p className="client-account__empty">Nenhuma notificação por enquanto.</p>}</div></section></div>}
        </header>
    );
}
