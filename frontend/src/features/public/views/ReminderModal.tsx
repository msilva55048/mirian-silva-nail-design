import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Lembrete do próximo horário. */
export function ReminderModal({site}: {site: PublicSiteModel}) {
    const {
        clientProfile, closeReminderModal, mockReminder, reminderAppointment, shouldShowReminderModal,
    } = site;

    return (
        shouldShowReminderModal && (
            <div className="client-reminder-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) closeReminderModal(); }}>
                <section className="client-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="client-reminder-title">
                    <header className="client-reminder-modal__header">
                        <img src="/logo-mirian.png?v=3" alt="" />
                        <div><strong>Mirian Silva</strong><span>Nail Designer</span></div>
                        <button type="button" className="client-reminder-modal__close" aria-label="Fechar lembrete" onClick={closeReminderModal}>×</button>
                    </header>
                    <div className="client-reminder-modal__body">
                        <h1 id="client-reminder-title">Lembrete de horário</h1>
                        {mockReminder ? (
                            <><p>Olá, MOISÉS! ✨</p><p>Passando para te lembrar do <strong>agendamento</strong> comigo daqui a pouco.</p><dl><div><dt>💅 Serviço</dt><dd>Esmaltação em Gel com Blindagem</dd></div><div><dt>🗓️ Data</dt><dd>25/12/2026</dd></div><div><dt>🕐 Horário</dt><dd>12:00</dd></div></dl><p>Te aguardo!</p></>
                        ) : (
                            <><p>Olá, {clientProfile?.full_name.split(/\s+/)[0].toUpperCase()}! ✨</p><p>Passando para te lembrar do <strong>agendamento</strong> comigo daqui a pouco.</p><dl><div><dt>💅 Serviço</dt><dd>{reminderAppointment?.service_name}</dd></div><div><dt>🗓️ Data</dt><dd>{reminderAppointment && new Date(`${reminderAppointment.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}</dd></div><div><dt>🕐 Horário</dt><dd>{reminderAppointment && String(reminderAppointment.start_time).slice(0, 5)}</dd></div></dl><p>Te aguardo!</p></>
                        )}
                        <button type="button" className="client-reminder-modal__action" onClick={closeReminderModal}>Voltar para meus agendamentos</button>
                    </div>
                </section>
            </div>
        )
    );
}
