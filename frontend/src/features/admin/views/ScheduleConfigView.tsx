import {getMonthCellsForDate} from "../../../shared/calendar";
import {
    ADMIN_WEEKDAY_START_MINUTES_FROM_OCTOBER_14_2026,
    ADMIN_WEEKEND_START_MINUTES_FROM_OCTOBER_14_2026,
    formatDateForInput,
    minutesToTime,
} from "../../../shared/domain";
import {PersonalBlockTimePicker} from "../PersonalBlockTimePicker";
import {type AdminPanelModel} from "../hooks/useAdminPanel";

/** Configuração de horários. */
export function ScheduleConfigView({admin}: {admin: AdminPanelModel}) {
    const {
        adminServices, createScheduleEntry, filteredScheduleEntryClients, isCreatingScheduleEntry,
        isSavingScheduleConfig, scheduleConfigCalendarMonth, scheduleConfigDate, scheduleConfigError,
        scheduleConfigSuccess, scheduleEntryClient, scheduleEntryClientSearch, scheduleEntryServiceId,
        scheduleEntryTime, selectScheduleConfigDate, setIsCreatingScheduleEntry, setScheduleConfigCalendarMonth,
        setScheduleConfigError, setScheduleConfigSuccess, setScheduleEntryClient, setScheduleEntryClientSearch,
        setScheduleEntryServiceId, setScheduleEntryTime,
    } = admin;

    return (
        <section className="admin-settings admin-schedule-page">
            {isCreatingScheduleEntry ? (
                <section className="admin-schedule-entry-page">
                    <button type="button" className="admin-schedule-entry-page__back" onClick={() => { setIsCreatingScheduleEntry(false); setScheduleConfigError(""); }}>‹ Voltar</button>
                    <span className="admin-settings__eyebrow">CONFIGURAÇÃO DE HORÁRIOS</span>
                    <h2>Criar horário</h2>
                    {scheduleConfigSuccess && <p className="admin-settings__message admin-settings__message--success" role="status">{scheduleConfigSuccess}</p>}
                    <section className="admin-schedule-entry-card">
                        <div className="admin-schedule-entry-field">
                            <span>Data</span>
                            <div className="admin-manual-month-calendar admin-month-calendar--same-size">
                                <div className="admin-manual-month-calendar__header">
                                    <button type="button" aria-label="Mês anterior" onClick={() => setScheduleConfigCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                    <strong>{scheduleConfigCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                    <button type="button" aria-label="Próximo mês" onClick={() => setScheduleConfigCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                </div>
                                <div className="admin-manual-month-calendar__weekdays">{["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => <span key={day}>{day}</span>)}</div>
                                <div className="admin-manual-month-calendar__grid">
                                    {getMonthCellsForDate(formatDateForInput(scheduleConfigCalendarMonth)).map((date, index) => date ? (() => {
                                        const past = date < formatDateForInput(new Date());
                                        return <button key={date} type="button" disabled={past} aria-pressed={scheduleConfigDate === date} className={scheduleConfigDate === date ? "is-selected" : past ? "is-past" : ""} onClick={() => selectScheduleConfigDate(date)}>{new Date(date + "T12:00:00").getDate()}</button>;
                                    })() : <span className="is-empty" key={"schedule-entry-empty-" + index} />)}
                                </div>
                            </div>
                            <strong className="admin-schedule-entry-selected-date">{new Date(scheduleConfigDate + "T12:00:00").toLocaleDateString("pt-BR", {weekday: "long", day: "numeric", month: "long", year: "numeric"})}</strong>
                        </div>
                        <div className="admin-schedule-entry-field"><span>Horário</span><PersonalBlockTimePicker label="Horário" value={scheduleEntryTime} onChange={setScheduleEntryTime} disabled={isSavingScheduleConfig} /></div>
                        <div className="admin-schedule-entry-field">
                            <label htmlFor="schedule-entry-client-search">Cliente <small>(opcional)</small></label>
                            {scheduleEntryClient ? <div className="admin-schedule-entry-selected-client"><div><strong>{scheduleEntryClient.name}</strong><small>{scheduleEntryClient.phone}</small></div><button type="button" onClick={() => { setScheduleEntryClient(null); setScheduleEntryServiceId(""); }}>Trocar</button></div> : <>
                                <input id="schedule-entry-client-search" value={scheduleEntryClientSearch} onChange={(event) => setScheduleEntryClientSearch(event.target.value)} placeholder="Horário aberto · buscar cliente pelo nome ou telefone" autoComplete="off" />
                                {filteredScheduleEntryClients.length > 0 && <div className="admin-schedule-entry-client-results">{filteredScheduleEntryClients.map((client) => <button type="button" key={client.key} onClick={() => { setScheduleEntryClient(client); setScheduleEntryClientSearch(""); }}>{client.name}<small>{client.phone}</small></button>)}</div>}
                            </>}
                        </div>
                        {scheduleEntryClient && <div className="admin-schedule-entry-field"><label htmlFor="schedule-entry-service">Serviço <small>(obrigatório quando houver cliente)</small></label><select id="schedule-entry-service" value={scheduleEntryServiceId} onChange={(event) => setScheduleEntryServiceId(event.target.value)}><option value="">Selecione o serviço</option>{adminServices.map((service) => <option key={service.id} value={String(service.id)}>{service.name}</option>)}</select></div>}
                        <p className="admin-schedule-entry-note">{scheduleEntryClient ? "O horário será criado como agendamento vinculado à cliente selecionada." : "Sem cliente selecionada, será criado um horário aberto."}</p>
                        {scheduleConfigError && <p className="admin-settings__message admin-settings__message--error" role="alert">{scheduleConfigError}</p>}
                        <div className="admin-schedule-entry-actions"><button type="button" className="admin-schedule-entry-actions__secondary" onClick={() => { setIsCreatingScheduleEntry(false); setScheduleConfigError(""); }}>Cancelar</button><button type="button" disabled={isSavingScheduleConfig || !scheduleEntryTime || (Boolean(scheduleEntryClient) && !scheduleEntryServiceId)} onClick={() => void createScheduleEntry()}>{isSavingScheduleConfig ? "Criando..." : scheduleEntryClient ? "Criar agendamento" : "Criar horário"}</button></div>
                    </section>
                </section>
            ) : <>
                {scheduleConfigSuccess && <p className="admin-settings__message admin-settings__message--success" role="status">{scheduleConfigSuccess}</p>}
                <section className="admin-schedule-overview-card">
                    <div className="admin-schedule-overview-card__top"><div><h3>Disponibilidade regular</h3><p>Segunda a sexta e sábado</p></div><button type="button" onClick={() => { setIsCreatingScheduleEntry(true); setScheduleConfigError(""); setScheduleConfigSuccess(""); }}>{"＋ Novo horário"}</button></div>
                    <div className="admin-schedule-overview-day"><strong>Segunda a sexta</strong><div className="admin-schedule-overview-times">{ADMIN_WEEKDAY_START_MINUTES_FROM_OCTOBER_14_2026.filter((_, index) => index % 4 === 0 || index === 13 || index === ADMIN_WEEKDAY_START_MINUTES_FROM_OCTOBER_14_2026.length - 1).map((minute) => <span key={minute}>{minutesToTime(minute)}</span>)}</div></div>
                    <div className="admin-schedule-overview-day"><strong>Sábado</strong><div className="admin-schedule-overview-times">{ADMIN_WEEKEND_START_MINUTES_FROM_OCTOBER_14_2026.filter((_, index) => index % 4 === 0 || index === ADMIN_WEEKEND_START_MINUTES_FROM_OCTOBER_14_2026.length - 1).map((minute) => <span key={minute}>{minutesToTime(minute)}</span>)}</div></div>
                    <p className="admin-schedule-overview-footnote">Os horários criados por data aparecem no calendário e ficam disponíveis para agendamento.</p>
                </section>
            </>}
        </section>
    );
}
