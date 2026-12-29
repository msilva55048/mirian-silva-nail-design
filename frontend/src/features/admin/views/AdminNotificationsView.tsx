import {NotificationCard} from "../../shared/NotificationCard";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {SharedWaitlist} from "../SharedWaitlist";
import {type AdminReferral} from "../types";
import {FreeSlotsCard} from "./FreeSlotsCard";
import {InactiveClientsCard} from "./InactiveClientsCard";

/** Página do sino do painel: indicações, lista de espera, clientes sem agendar e horários livres. */
export function AdminNotificationsView({admin}: {admin: AdminPanelModel}) {
    const {
        adminClientProfiles, adminNow, adminPushMessage, adminPushState, adminReferrals, adminReferralsError,
        adminServices, clients, getWaitlistAvailableTimes, inviteWaitlistClient, isLoadingAdminReferrals,
        isUpdatingAdminPush, openNewAppointmentFromAvailableTime, toggleAdminPush,
    } = admin;

    const groups = Object.values(adminReferrals.reduce<Record<string, {name: string; items: AdminReferral[]}>>((all, referral) => {
        const group = all[referral.referrer_id] ?? {name: referral.referrer_name, items: []};
        group.items.push(referral);
        all[referral.referrer_id] = group;
        return all;
    }, {}));

    return (
        <section className="admin-content-section admin-notifications-page" aria-labelledby="admin-notifications-title">
            <h2 id="admin-notifications-title">Notificações</h2>
            <div className="client-notification-push-control">
                <div className="client-notification-push-control__copy">
                    <strong>Ativar notificações</strong>
                    <span>{adminPushState === "enabled" ? "Notificações ativadas" : adminPushState === "loading" ? "Verificando status..." : adminPushState === "blocked" ? "Permissão de notificações bloqueada no navegador" : adminPushState === "unsupported" ? "Este navegador não oferece suporte a Web Push" : adminPushState === "configuration-error" ? "Configuração Web Push indisponível" : adminPushState === "error" ? "Não foi possível confirmar o status" : "Notificações desativadas"}</span>
                </div>
                <button type="button" role="switch" aria-checked={adminPushState === "enabled"} aria-label={adminPushState === "enabled" ? "Notificações ADM ativadas" : "Ativar notificações ADM"} className={`client-notification-push-toggle${adminPushState === "enabled" ? " is-active" : ""}`} disabled={isUpdatingAdminPush || adminPushState === "enabled" || adminPushState === "loading" || adminPushState === "unsupported" || adminPushState === "configuration-error" || adminPushState === "blocked"} onClick={() => void toggleAdminPush()} />
            </div>
            {adminPushMessage && <p className="admin-notifications-message" role="status">{adminPushMessage}</p>}
            {adminPushState === "error" && <button className="admin-notifications-retry" type="button" disabled={isUpdatingAdminPush} onClick={() => void toggleAdminPush()}>Tentar verificar novamente</button>}

            <NotificationCard title="Indicações">
                {isLoadingAdminReferrals ? <p>Carregando indicações...</p> : adminReferralsError ? <p role="alert">{adminReferralsError}</p> : groups.length ? groups.map((group) => <div key={group.name} className="referral-state-card__group"><strong>{group.name}</strong>{group.items.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><span>{referral.referred_name}</span><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; benefício pendente de regularização.</small>)}</article>)}</div>) : <p>Nenhuma cliente possui indicação ativa no momento.</p>}
            </NotificationCard>

            <NotificationCard title="Lista de espera">
                <SharedWaitlist profiles={adminClientProfiles} services={adminServices} onBook={inviteWaitlistClient} onGetAvailableTimes={getWaitlistAvailableTimes}/>
            </NotificationCard>

            <NotificationCard title="Clientes sem agendar">
                <InactiveClientsCard clients={clients} today={adminNow}/>
            </NotificationCard>

            <NotificationCard title="Horários livres">
                <FreeSlotsCard onPick={openNewAppointmentFromAvailableTime}/>
            </NotificationCard>
        </section>
    );
}
