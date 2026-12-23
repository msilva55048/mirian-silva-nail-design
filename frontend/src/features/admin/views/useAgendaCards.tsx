import {formatCurrency, formatDateForInput} from "../../../shared/domain";
import {normalizeBrazilianWhatsAppNumber} from "../../../shared/whatsapp";
import ProfilePhoto from "../../shared/ProfilePhoto";
import {type AdminAgendaEntry} from "../adminAgendaBlocks";
import {type AdminFinance} from "../hooks/useAdminFinance";
import {type AppointmentEditor} from "../hooks/useAppointmentEditor";
import {type ClientList} from "../hooks/useClientList";
import {type ScheduleBlocks} from "../hooks/useScheduleBlocks";
import {type WhatsAppMessages} from "../hooks/useWhatsAppMessages";
import {type AdminScheduleState} from "../state/useAdminScheduleState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment, type AdminScheduleBlock} from "../types";
import {formatAdminDate, getWhatsAppNotificationLabel} from "../utils";
import {type AppointmentEditorView} from "./useAppointmentEditorView";

/** Avisa que a cliente ganhou 30% de desconto por uma indicação. */
const referralDiscountBadge = <span className="admin-referral-discount" title="30% de desconto de indicação">-30%</span>;

/** Avisa que é o primeiro horário de uma cliente que veio por indicação. */
const referredClientBadge = <span className="admin-referral-discount admin-referral-discount--referred" title="Cliente que veio por indicação">Indicada</span>;

/** Desenha os cards de agendamento e de bloqueio. */
export function useAgendaCards(admin: AdminSessionState & AppointmentEditorState & AdminScheduleState & AppointmentEditor & ClientList & AdminFinance & WhatsAppMessages & ScheduleBlocks & AppointmentEditorView) {
    const {
        adminClientProfiles, blockError, canRestoreCancelledAppointment, confirmAndDeleteScheduleBlock,
        expandedAppointmentCardId, getAdminAppointmentDisplayStatusLabel, getAdminAppointmentStatusClassName,
        getDueNotificationTypes, getWhatsAppUrl, goToClientFromAppointment, isActiveReferralAppointment, isActiveReferredFirstAppointment, isDeletingScheduleBlock,
        openAppointmentDetails, openPersonalBlockEditor, openWhatsAppNotification, removePendingScheduleBlock,
        renderSelectedAppointmentEditor, scheduleBlockPendingDelete, selectedAdminAppointment,
        setAppointmentToRestore, setBlockError, setExpandedAppointmentCardId, setScheduleBlockPendingDelete,
        toggleAppointmentPayment, updatingPaymentAppointmentIds,
    } = admin;

    function renderPaymentToggle(appointment: AdminAppointment) {
        const today = formatDateForInput(new Date());
        const isActiveAppointment =
            appointment.appointment_date >= today &&
            appointment.status !== "completed" &&
            appointment.status !== "cancelled" &&
            appointment.status !== "no-show";

        if (!isActiveAppointment) return null;

        const isPaid = Boolean(appointment.is_paid);
        const isUpdating = updatingPaymentAppointmentIds.includes(appointment.id);

        return (
            <div
                className={`admin-payment-control${isPaid ? " is-paid" : " is-unpaid"}`}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
            >
                <small>{isPaid ? "Pago" : "Não pago"}</small>
                <button
                    type="button"
                    role="switch"
                    aria-checked={isPaid}
                    aria-label={`${isPaid ? "Marcar como não pago" : "Marcar como pago"}: ${appointment.client_name}`}
                    title={isPaid ? "Pago — toque para alterar" : "Não pago — toque para alterar"}
                    disabled={isUpdating}
                    onClick={() => void toggleAppointmentPayment(appointment)}
                >
                    <span />
                </button>
            </div>
        );
    }

    const renderBlockCard = (block: AdminScheduleBlock) => {
        const reason = block.reason?.trim() ?? "";
        const isPersonalCommitment = Boolean(block.is_personal_commitment);

        return (
            <article
                key={`schedule-block-${block.id}`}
                className={`admin-booking-card admin-block-card admin-agenda-block-row${isPersonalCommitment ? " admin-block-card--personal" : ""}`}
                style={isPersonalCommitment ? {border: "2px solid rgba(150, 72, 92, .38)", background: "linear-gradient(135deg, rgba(255, 249, 250, .98), rgba(255, 255, 255, .96))"} : undefined}
                aria-label={`Bloqueado de ${String(block.start_time).slice(0, 5)} a ${String(block.end_time).slice(0, 5)}, ${formatAdminDate(block.block_date)}`}
            >
                <div className="admin-block-card__top">
                    <span className="admin-block-card__time">
                        {String(block.start_time).slice(0, 5)} – {String(block.end_time).slice(0, 5)}
                    </span>
                    <span className="admin-block-card__badge">{isPersonalCommitment ? "Compromisso pessoal" : "Horário bloqueado"}</span>
                </div>
                <h3>BLOQUEADO</h3>
                {reason && <p className="admin-block-card__reason" style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{reason}</p>}
                <div className="admin-booking-card__compact-date">
                    <span>Data:</span>
                    <strong>{formatAdminDate(block.block_date)}</strong>
                </div>
                {isPersonalCommitment && (
                    <div className="admin-booking-card__footer" style={{display: "flex", gap: 8, flexWrap: "wrap"}}>
                        <button type="button" onClick={() => openPersonalBlockEditor(block)}>Editar compromisso</button>
                        {scheduleBlockPendingDelete?.id === block.id ? (
                            <div className="admin-block-inline-confirm" role="group" aria-label="Confirmar remoção do bloqueio">
                                <span>Remover este bloqueio?</span>
                                {blockError && <small role="alert">{blockError}</small>}
                                <button type="button" disabled={isDeletingScheduleBlock} onClick={() => { setScheduleBlockPendingDelete(null); setBlockError(""); }}>Cancelar</button>
                                <button type="button" disabled={isDeletingScheduleBlock} onClick={() => void removePendingScheduleBlock()}>{isDeletingScheduleBlock ? "Removendo..." : "Confirmar remoção"}</button>
                            </div>
                        ) : (
                            <button type="button" onClick={() => void confirmAndDeleteScheduleBlock(block)}>Remover bloqueio</button>
                        )}
                    </div>
                )}
            </article>
        );
    };

    const renderAdminAgendaEntry = (
        entry: AdminAgendaEntry<AdminAppointment, AdminScheduleBlock>,
    ) => entry.kind === "block"
        ? renderBlockCard(entry.block)
        : renderAppointmentCard(entry.appointment);

    const renderAdminAgendaClientRow = (appointment: AdminAppointment) => {
        const isExpanded = expandedAppointmentCardId === appointment.id;
        const profile = adminClientProfiles.find((item) => item.id === appointment.client_id);
        const dueTypes = getDueNotificationTypes(appointment).filter(() => !appointment.confirmation_sent_at);

        return (
            <article className={`admin-agenda-client-row${isExpanded ? " is-expanded" : ""}`} key={appointment.id}>
                <div className="admin-agenda-client-row__main">
                    <time>{appointment.completion_recorded_without_time ? "—" : String(appointment.start_time).slice(0, 5)}</time>
                    {profile
                        ? <ProfilePhoto profileId={profile.id} name={appointment.client_name} path={profile.profile_photo_path} size={38} />
                        : <ProfilePhoto profileId="unavailable" name={appointment.client_name} size={38} />}
                    <div className="admin-agenda-client-row__identity">
                        <strong>{appointment.client_name}</strong>
                        <span>{appointment.service_name}</span>
                    </div>
                </div>
                <div className="admin-agenda-client-row__status-line">
                    <span className="admin-status-group">
                        <span className={getAdminAppointmentStatusClassName(appointment)}>{getAdminAppointmentDisplayStatusLabel(appointment)}</span>
                        {isActiveReferredFirstAppointment(appointment) && referredClientBadge}
                        {isActiveReferralAppointment(appointment) && referralDiscountBadge}
                    </span>
                    <div className="admin-agenda-client-row__quick-actions">
                        <button
                            className={`admin-agenda-client-row__payment-button${appointment.is_paid ? " is-paid" : " is-unpaid"}`}
                            type="button"
                            aria-pressed={Boolean(appointment.is_paid)}
                            disabled={updatingPaymentAppointmentIds.includes(appointment.id)}
                            onClick={() => void toggleAppointmentPayment(appointment)}
                        >
                            {appointment.is_paid ? "Pago" : "Não pago"}
                        </button>
                        <button
                            className="admin-agenda-client-row__details-button"
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedAppointmentCardId((current) => current === appointment.id ? null : appointment.id)}
                        >
                            {isExpanded ? "Fechar" : "Detalhes"}
                        </button>
                    </div>
                </div>
        {isExpanded && (
                    <div className="admin-agenda-client-row__details">
                        <div><span>Data</span><strong>{formatAdminDate(appointment.appointment_date)}</strong></div>
                        <div><span>Duração</span><strong>{appointment.duration_minutes} min</strong></div>
                        <div><span>Valor</span><strong>{appointment.price_cents !== null ? formatCurrency(appointment.price_cents) : "Não informado"}</strong></div>
                        <div><span>Telefone</span><strong>{appointment.client_phone}</strong></div>
                        <div className="admin-agenda-client-row__actions">
                            <button type="button" onClick={() => openAppointmentDetails(appointment)}>Editar agendamento</button>
                            <button type="button" onClick={() => goToClientFromAppointment(appointment)}>Ir para cliente</button>
                            {canRestoreCancelledAppointment(appointment) && <button type="button" className="admin-restore-completed-button" onClick={() => setAppointmentToRestore(appointment)}>Restaurar como realizado</button>}
                            {dueTypes.map((type) => <a key={type} href={getWhatsAppUrl(appointment, type)} onClick={(event) => void openWhatsAppNotification(event, appointment, type)}>{getWhatsAppNotificationLabel(type)}</a>)}
                        </div>
                        {selectedAdminAppointment?.id === appointment.id && <div className="admin-agenda-client-row__inline-editor">{renderSelectedAppointmentEditor()}</div>}
                    </div>
                )}
            </article>
        );
    };

    const renderAppointmentCard = (appointment: AdminAppointment) => {
        const dueTypes = getDueNotificationTypes(appointment).filter(() =>
            !appointment.confirmation_sent_at,
        );
        const isExpanded = expandedAppointmentCardId === appointment.id;
        const appointmentProfile = adminClientProfiles.find((profile) => profile.id === appointment.client_id);

        function toggleAppointmentCard() {
            setExpandedAppointmentCardId((current) =>
                current === appointment.id ? null : appointment.id,
            );
        }

        return (
            <article
                key={appointment.id}
                className={`admin-booking-card admin-booking-card--collapsible${isExpanded ? " is-expanded" : ""}${appointment.status === "cancelled" ? " is-cancelled" : ""}`}
                onClick={toggleAppointmentCard}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleAppointmentCard();
                    }
                }}
            >
                {renderPaymentToggle(appointment)}

                <div className="admin-booking-card__top">
                    <div className="admin-booking-card__client-heading">
                        {appointmentProfile ? <ProfilePhoto profileId={appointmentProfile.id} name={appointment.client_name} path={appointmentProfile.profile_photo_path} size={38} /> : <ProfilePhoto profileId="unavailable" name={appointment.client_name} size={38} />}
                        <div>
                        <span className="admin-booking-card__time">
                            {appointment.completion_recorded_without_time ? "Sem horário" : String(appointment.start_time).slice(0, 5)}
                        </span>
                        <h3>{appointment.client_name}</h3>
                        </div>
                    </div>

                    <span className="admin-status-group">
                        <span className={getAdminAppointmentStatusClassName(appointment)}>
                            {getAdminAppointmentDisplayStatusLabel(appointment)}
                        </span>
                        {isActiveReferredFirstAppointment(appointment) && referredClientBadge}
                        {isActiveReferralAppointment(appointment) && referralDiscountBadge}
                    </span>
                </div>

                <div className="admin-booking-card__compact-date">
                    <span>Data</span>
                    <strong>{formatAdminDate(appointment.appointment_date)}</strong>
                </div>

                {isExpanded && (
                    <>
                        <div className="admin-booking-card__details admin-booking-card__details--expanded">
                            <div>
                                <span>Serviço</span>
                                <strong>{appointment.service_name}</strong>
                            </div>
                            <div>
                                <span>Duração</span>
                                <strong>{appointment.duration_minutes} min</strong>
                            </div>
                            <div>
                                <span>Valor</span>
                                <strong>
                                    {appointment.price_cents !== null
                                        ? formatCurrency(appointment.price_cents)
                                        : "Não informado"}
                                </strong>
                                {appointment.referral_discount_percent === 30 && (
                                    <small className="admin-booking-card__discount-note">
                                        30% de desconto de indicação
                                    </small>
                                )}
                            </div>
                            <div>
                                <span>Telefone</span>
                                {(() => {
                                    const whatsappNumber = normalizeBrazilianWhatsAppNumber(appointment.client_phone);
                                    return whatsappNumber ? (
                                        <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer">
                                            <strong>{appointment.client_phone}</strong>
                                        </a>
                                    ) : (
                                        <strong>{appointment.client_phone}</strong>
                                    );
                                })()}
                            </div>
                            <div className="admin-booking-card__music">
                                <span>Gosto musical</span>
                                <strong>{appointment.musical_taste?.trim() || "Não informado"}</strong>
                            </div>
                        </div>

                        <div
                            className="admin-booking-card__footer"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={() => openAppointmentDetails(appointment)}
                            >
                                Editar agendamento
                            </button>

                            <button
                                type="button"
                                onClick={() => goToClientFromAppointment(appointment)}
                            >
                                Ir para cliente
                            </button>

                            {canRestoreCancelledAppointment(appointment) && (
                                <button
                                    type="button"
                                    className="admin-restore-completed-button"
                                    onClick={() => setAppointmentToRestore(appointment)}
                                >
                                    Restaurar como realizado
                                </button>
                            )}

                            {dueTypes.map((type) => {
                                return (
                                    <div key={type}><a
                                        className="is-due"
                                        href={getWhatsAppUrl(appointment, type)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(event) =>
                                            void openWhatsAppNotification(event, appointment, type)
                                        }
                                    >
                                        {getWhatsAppNotificationLabel(type)}
                                    </a></div>
                                );
                            })}
                        </div>
                    </>
                )}

            </article>
        );
    };

    return {
        renderAdminAgendaClientRow, renderAdminAgendaEntry, renderBlockCard,
    };
}

export type AgendaCards = ReturnType<typeof useAgendaCards>;
