import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {type AdminReferral} from "../types";

/** Central de notificações do painel. */
export function AdminNotificationsModal({admin}: {admin: AdminPanelModel}) {
    const {
        adminNotificationsCloseRef, adminPushMessage, adminPushState, adminReferrals, adminReferralsError,
        closeAdminNotifications, isLoadingAdminReferrals, isUpdatingAdminPush, showAdminNotifications,
        toggleAdminPush,
    } = admin;

    return (
        showAdminNotifications && <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAdminNotifications(); }}>
            <section className="client-modal client-notifications-modal admin-notifications-modal" role="dialog" aria-modal="true" aria-labelledby="admin-notifications-title">
                <button ref={adminNotificationsCloseRef} className="client-modal__close" type="button" aria-label="Fechar Central de Notificações" onClick={closeAdminNotifications}>×</button>
                <div className="client-notifications-modal__header">
                    <div><span className="client-modal__eyebrow">Central de notificações</span><h2 id="admin-notifications-title">Notificações</h2></div>
                </div>
                <div className="client-notification-push-control">
                    <div className="client-notification-push-control__copy">
                        <strong>Ativar notificações</strong>
                        <span>{adminPushState === "enabled" ? "Notificações ativadas" : adminPushState === "loading" ? "Verificando status..." : adminPushState === "blocked" ? "Permissão de notificações bloqueada no navegador" : adminPushState === "unsupported" ? "Este navegador não oferece suporte a Web Push" : adminPushState === "configuration-error" ? "Configuração Web Push indisponível" : adminPushState === "error" ? "Não foi possível confirmar o status" : "Notificações desativadas"}</span>
                    </div>
                    <button type="button" role="switch" aria-checked={adminPushState === "enabled"} aria-label={adminPushState === "enabled" ? "Desativar notificações ADM" : "Ativar notificações ADM"} className={`client-notification-push-toggle${adminPushState === "enabled" ? " is-active" : ""}`} disabled={isUpdatingAdminPush || adminPushState === "loading" || adminPushState === "unsupported" || adminPushState === "configuration-error" || adminPushState === "blocked"} onClick={() => void toggleAdminPush()} />
                </div>
                {adminPushMessage && <p className="admin-notifications-message" role="status">{adminPushMessage}</p>}
                {adminPushState === "error" && <button className="admin-notifications-retry" type="button" disabled={isUpdatingAdminPush} onClick={() => void toggleAdminPush()}>Tentar verificar novamente</button>}
                <section className="referral-state-card"><span className="client-modal__eyebrow">Indicações</span><h3>Acompanhe as indicações das clientes.</h3>{isLoadingAdminReferrals ? <p>Carregando indicações...</p> : adminReferralsError ? <p role="alert">{adminReferralsError}</p> : adminReferrals.length ? Object.values(adminReferrals.reduce<Record<string, {name: string; items: AdminReferral[]}>>((groups, referral) => { const group = groups[referral.referrer_id] ?? {name: referral.referrer_name, items: []}; group.items.push(referral); groups[referral.referrer_id] = group; return groups; }, {})).map((group) => <div key={group.name} className="referral-state-card__group"><strong>{group.name}</strong>{group.items.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><span>{referral.referred_name}</span><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; benefício pendente de regularização.</small>)}</article>)}</div>) : <p>Nenhuma cliente possui indicação ativa no momento.</p>}</section>
                <div className="client-notifications-list"><p className="client-account__empty">Nenhuma notificação por enquanto.</p></div>
            </section>
        </div>
    );
}
