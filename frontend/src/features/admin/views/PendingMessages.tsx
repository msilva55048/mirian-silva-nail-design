import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {formatAdminDate, getWhatsAppNotificationLabel} from "../utils";

/** Mensagens de WhatsApp pendentes. */
export function PendingMessages({admin}: {admin: AdminPanelModel}) {
    const {
        adminView, getWhatsAppUrl, openWhatsAppNotification, pendingWhatsAppNotifications,
    } = admin;

    return (
        adminView === "agenda" && (
            <section className="admin-message-center" id="admin-pending-messages">
                <div className="admin-message-center__header">
                    <div>
                        <h2>Mensagens pendentes</h2>
                        <p>Abra o WhatsApp com a mensagem pronta e toque em enviar.</p>
                    </div>
                    <span className="admin-message-center__count">{pendingWhatsAppNotifications.length} {pendingWhatsAppNotifications.length === 1 ? "mensagem" : "mensagens"}</span>
                </div>
                {pendingWhatsAppNotifications.length ? (
                    <div className="admin-message-center__list">
                        {pendingWhatsAppNotifications.slice(0, 10).map(({appointment, type, key}) => (
                            <article className="admin-message-item" key={key}>
                                <div>
                                    <strong>{getWhatsAppNotificationLabel(type)} · {appointment.client_name}</strong>
                                    <span>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)} · {appointment.service_name}</span>
                                </div>
                                <a href={getWhatsAppUrl(appointment, type)} target="_blank" rel="noopener noreferrer" onClick={(event) => void openWhatsAppNotification(event, appointment, type)}>
                                    Abrir WhatsApp
                                </a>
                            </article>
                        ))}
                    </div>
                ) : (
                    <p className="admin-message-center__empty">Nenhuma mensagem pendente neste momento.</p>
                )}
            </section>
        )
    );
}
