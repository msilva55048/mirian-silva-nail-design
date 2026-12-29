import {formatWaitlistTimes} from "../../../shared/waitlistTimes";
import {type ReactNode} from "react";
import {formatClientAppointmentDate} from "../../../shared/clientDate";
import {NotificationCard} from "../../shared/NotificationCard";
import {type PublicSiteModel} from "../hooks/usePublicSite";

const formatDay = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR");

/** Página do sino: indicações, agendamentos e lista de espera. */
export function ClientNotificationsPage({site}: {site: PublicSiteModel}) {
    const {
        activeReferrals, cancelClientWaitlistRequest, clientAccountSection, clientAppointments,
        clientNotifications, clientPushError, clientPushState, clientUserId, clientWaitlistError,
        clientWaitlistLoading, clientWaitlistRequests, getClientAppointmentDisplayStatus,
        hasOpportunityDeepLink, markClientNotificationRead, showClientAccount, toggleClientPush,
    } = site;

    if (!showClientAccount || !clientUserId || hasOpportunityDeepLink || clientAccountSection !== "notifications") return null;

    const referralNotices = clientNotifications.filter((notice) => notice.type.startsWith("referral-"));
    const waitlistNotices = clientNotifications.filter((notice) => notice.type.startsWith("waitlist-"));
    const appointmentNotices = clientNotifications.filter((notice) => !referralNotices.includes(notice) && !waitlistNotices.includes(notice));
    const activeRequests = clientWaitlistRequests.filter((request) => request.status === "active");

    const card = (title: string, notices: typeof clientNotifications, content: ReactNode, showNotices = true) => (
        <NotificationCard title={title} hasUnread={notices.some((notice) => !notice.read_at)} onOpen={() => notices.forEach((notice) => void markClientNotificationRead(notice))}>
            {content}
            {showNotices && notices.length > 0 && <>
                <h4>Avisos</h4>
                {notices.map((notice) => <article className="notification-card__notice" key={notice.id}><strong>{notice.title}</strong><p>{notice.message}</p><small>{new Date(notice.created_at).toLocaleString("pt-BR", {timeZone: "America/Sao_Paulo"})}</small></article>)}
            </>}
        </NotificationCard>
    );

    return (
        <div className="client-account-page-shell">
            <section className="client-modal client-modal--account client-account-page-card">
                <span className="client-modal__eyebrow">Central de notificações</span>
                <h2>Notificações</h2>
                <div className="client-notification-push-control">
                    <div className="client-notification-push-control__copy"><strong>Ativar notificações</strong><span>{clientPushState === "active" ? "Notificações ativadas" : clientPushState === "loading" ? "Verificando status..." : clientPushState === "ios-home-screen" ? "Adicione à Tela de Início para ativar" : "Notificações desativadas"}</span></div>
                    <button type="button" role="switch" aria-checked={clientPushState === "active"} aria-label={clientPushState === "active" ? "Notificações ativadas" : "Ativar notificações"} className={`client-notification-push-toggle${clientPushState === "active" ? " is-active" : ""}`} disabled={clientPushState === "loading" || clientPushState === "active"} onClick={() => void toggleClientPush()} />
                </div>
                {clientPushError && <p className="client-push-hint" role="status">{clientPushError}</p>}

                {card("Indicações", referralNotices, activeReferrals.length
                    ? activeReferrals.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><strong>{referral.referred_name}</strong><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; desconto pendente de regularização.</small>)}</article>)
                    : <p>Você não possui indicações ativas para resgatar desconto no momento. Compartilhe seu link de indicação e acompanhe por aqui o status das suas amigas indicadas.</p>)}

                {card("Agendamentos", appointmentNotices, clientAppointments.length
                    ? clientAppointments.slice(0, 10).map((appointment) => <article key={appointment.id} className="referral-state-card__item"><strong>{appointment.service_name}</strong><span>{formatClientAppointmentDate(appointment.appointment_date)}{!appointment.completion_recorded_without_time && <> às {String(appointment.start_time).slice(0, 5)}</>}</span><span className={`client-account__status status-${getClientAppointmentDisplayStatus(appointment).className}`}>{getClientAppointmentDisplayStatus(appointment).label}</span></article>)
                    : <p>Você ainda não possui agendamentos.</p>, false)}

                {card("Lista de espera", waitlistNotices, <>
                    {clientWaitlistError && <p className="client-auth-message is-error">{clientWaitlistError}</p>}
                    {clientWaitlistLoading && !activeRequests.length ? <p>Carregando...</p> : activeRequests.length
                        ? activeRequests.map((request) => <article className="client-waitlist-request" key={request.id}><strong>{request.service_name_snapshot}</strong><span>Semana: {formatDay(request.week_start)} a {formatDay(request.week_end)}</span>{request.preferred_times?.length ? <span>Horários: {formatWaitlistTimes(request.preferred_times)}</span> : null}<button type="button" onClick={() => void cancelClientWaitlistRequest(request)}>Sair da lista</button></article>)
                        : <p>Você não está na lista de espera.</p>}
                </>)}
            </section>
        </div>
    );
}
