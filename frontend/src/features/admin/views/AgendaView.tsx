import {formatDateForInput} from "../../../shared/domain";
import {waitsForHistory} from "../adminHistory";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {addDaysToInputDate, formatAdminDate} from "../utils";

/** Agenda do dia e da semana. */
export function AgendaView({admin}: {admin: AdminPanelModel}) {
    const {
        adminView, agendaAvailableTimes, agendaCalendarMonth, agendaDate, agendaDateAppointmentCount,
        agendaPickerMonthLabel, agendaVisibleWeekDates, dailyAgendaEntries, getAgendaMonthCalendarCells,
        isLoading, isLoadingHistory, moveAgendaPickerWeek, openAgendaMonthCalendar, openNewAppointmentFromAvailableTime,
        renderAdminAgendaClientRow, renderAdminAgendaEntry, renderBlockCard,
        selectAgendaPickerDate, setAgendaCalendarMonth, setAgendaDate, setAgendaWeekReferenceDate,
        setShowAgendaDatePicker, setShowAgendaMonthCalendar, showAgendaDatePicker, showAgendaMonthCalendar,
        weekDates, weeklyAgendaEntries,
    } = admin;

    return (
        (adminView === "agenda" || adminView === "week") && (
            <section className="admin-top-agenda">
                <div className="admin-top-agenda__header">
                    <div>
                        <span>{adminView === "agenda" ? "Atendimentos do dia" : "Atendimentos da semana"}</span>
                        <strong>
                            {adminView === "agenda"
                                ? formatAdminDate(agendaDate)
                                : `${formatAdminDate(weekDates[0])} até ${formatAdminDate(weekDates[6])}`}
                        </strong>
                    </div>
                    <div className="admin-section-date-controls admin-section-date-controls--agenda">
                        {adminView === "week" && (
                            <button
                                type="button"
                                disabled={agendaDate <= formatDateForInput(new Date())}
                                onClick={() => {
                                    const today = formatDateForInput(new Date());
                                    const previousDate = addDaysToInputDate(agendaDate, -7);
                                    const nextDate = previousDate < today ? today : previousDate;
                                    setAgendaDate(nextDate);
                                    setAgendaWeekReferenceDate(nextDate);
                                    setShowAgendaDatePicker(false);
                                    setShowAgendaMonthCalendar(true);
                                }}
                            >
                                ←
                            </button>
                        )}

                        <div
                            className={`admin-agenda-date-picker${
                                adminView === "agenda" ? " is-inline" : ""
                            }`}
                        >
                            {adminView === "week" && (
                                <button
                                    type="button"
                                    className={`admin-agenda-date-picker__trigger${
                                        showAgendaDatePicker ? " is-open" : ""
                                    }`}
                                    onClick={() =>
                                        setShowAgendaDatePicker((current) => {
                                            const nextValue = !current;

                                            if (nextValue) {
                                                setAgendaWeekReferenceDate(agendaDate);
                                                setShowAgendaMonthCalendar(true);
                                            }

                                            return nextValue;
                                        })
                                    }
                                >
                                    <span className="admin-agenda-date-picker__trigger-text">
                                        <small>Semana selecionada</small>
                                        <strong>
                                            {`${formatAdminDate(
                                                weekDates[0],
                                            )} até ${formatAdminDate(
                                                weekDates[6],
                                            )}`}
                                        </strong>
                                    </span>

                                    <span className="admin-agenda-date-picker__chevron">
                                        {showAgendaDatePicker ? "⌃" : "⌄"}
                                    </span>
                                </button>
                            )}

                            {(adminView === "agenda" || showAgendaDatePicker) && (
                                <div className="admin-agenda-date-picker__panel">
                                    <div className="admin-manual-week-picker">
                                        <div className="admin-manual-week-picker__top">
                                            <div className="admin-manual-week-picker__month">
                                                <strong>{agendaPickerMonthLabel}</strong>
                                                <button
                                                    type="button"
                                                    onClick={openAgendaMonthCalendar}
                                                    aria-label="Abrir calendário do mês"
                                                >
                                                    📅
                                                </button>
                                            </div>

                                            <div className="admin-manual-week-picker__navs">
                                                <button
                                                    type="button"
                                                    onClick={() => moveAgendaPickerWeek(-1)}
                                                    aria-label="Semana anterior"
                                                >
                                                    ‹
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => moveAgendaPickerWeek(1)}
                                                    aria-label="Próxima semana"
                                                >
                                                    ›
                                                </button>
                                            </div>
                                        </div>

                                        {showAgendaMonthCalendar && (
                                            <div className="admin-manual-month-calendar admin-month-calendar--same-size">
                                                <h2 className="admin-agenda-calendar-title">Calendário do mês</h2>
                                                <div className="admin-manual-month-calendar__header">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setAgendaCalendarMonth(
                                                                (current) =>
                                                                    new Date(
                                                                        current.getFullYear(),
                                                                        current.getMonth() - 1,
                                                                        1,
                                                                    ),
                                                            )
                                                        }
                                                    >
                                                        ‹
                                                    </button>
                                                    <strong>
                                                        {agendaCalendarMonth.toLocaleDateString("pt-BR", {
                                                            month: "long",
                                                            year: "numeric",
                                                        })}
                                                    </strong>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setAgendaCalendarMonth(
                                                                (current) =>
                                                                    new Date(
                                                                        current.getFullYear(),
                                                                        current.getMonth() + 1,
                                                                        1,
                                                                    ),
                                                            )
                                                        }
                                                    >
                                                        ›
                                                    </button>
                                                </div>

                                                <div className="admin-manual-month-calendar__weekdays">
                                                    {["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map(
                                                        (day) => <span key={day}>{day}</span>,
                                                    )}
                                                </div>

                                                <div className="admin-manual-month-calendar__grid">
                                                    {getAgendaMonthCalendarCells().map((date, index) => {
                                                        if (!date) {
                                                            return (
                                                                <span
                                                                    className="is-empty"
                                                                    key={`agenda-empty-${index}`}
                                                                />
                                                            );
                                                        }

                                                        const isPast =
                                                            date < formatDateForInput(new Date());

                                                        return (
                                                            <button
                                                                type="button"
                                                                key={date}
                                                                className={`${agendaDate === date ? "is-selected" : ""}${isPast ? " is-history" : ""}`}
                                                                onClick={() => selectAgendaPickerDate(date)}
                                                            >
                                                                <span>{new Date(`${date}T12:00:00`).getDate()}</span>
                                                                {agendaDate === date && <small>{isLoading || waitsForHistory(isLoadingHistory, date) ? "…" : `${agendaDateAppointmentCount} ${agendaDateAppointmentCount === 1 ? "horário" : "horários"}`}</small>}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}<div className="admin-manual-week-days admin-manual-week-days--seven">
                                        {agendaVisibleWeekDates.map((date) => {
                                            const parsed = new Date(`${date}T12:00:00`);
                                            const isPast = date < formatDateForInput(new Date());

                                            return (
                                                <button
                                                    key={date}
                                                    type="button"
                                                    className={`admin-manual-week-day${agendaDate === date ? " is-selected" : ""}${isPast ? " is-history" : ""}`}
                                                    onClick={() => selectAgendaPickerDate(date)}
                                                >
                                                    <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                    <strong>{String(parsed.getDate()).padStart(2, "0")}</strong>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    </div>
                                </div>
                            )}
                        </div>

                        {adminView === "week" && (
                            <button
                                type="button"
                                onClick={() => {
                                    const nextDate = addDaysToInputDate(agendaDate, 7);
                                    setAgendaDate(nextDate);
                                    setAgendaWeekReferenceDate(nextDate);
                                    setShowAgendaDatePicker(false);
                                    setShowAgendaMonthCalendar(true);
                                }}
                            >
                                →
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                const now = new Date();
                                const today = formatDateForInput(now);

                                setAgendaDate(today);
                                setAgendaWeekReferenceDate(today);
                                setAgendaCalendarMonth(
                                    new Date(now.getFullYear(), now.getMonth(), 1),
                                );
                                setShowAgendaDatePicker(adminView === "agenda");
                                setShowAgendaMonthCalendar(true);
                            }}
                        >
                            Hoje
                        </button>
                    </div>
                </div>

                {adminView === "agenda" && (
                    <div className="admin-top-agenda__header admin-available-times-panel">
                        <div style={{width: "100%"}}>
                            <span>Horários disponíveis</span>
                            {isLoading || waitsForHistory(isLoadingHistory, agendaDate) ? (
                                <div className="admin-loading">Carregando...</div>
                            ) : (
                                <>
                                    <strong>{agendaAvailableTimes.length} {agendaAvailableTimes.length === 1 ? "horário" : "horários"}</strong>

                                    {agendaAvailableTimes.length ? (
                                        <div className="admin-manual-times">
                                            {agendaAvailableTimes.map((time) => (
                                                <button
                                                    key={time}
                                                    type="button"
                                                    aria-label={`Criar novo agendamento às ${time}`}
                                                    title={`Novo agendamento às ${time}`}
                                                    onClick={() =>
                                                        openNewAppointmentFromAvailableTime(time)
                                                    }
                                                >
                                                    {time}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="admin-empty admin-empty--top">
                                            Nenhum horário disponível nesta data.
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}

                                        {isLoading || waitsForHistory(isLoadingHistory, adminView === "week" ? weekDates[0] : agendaDate) ? (
                    <div className="admin-loading">Carregando...</div>
                ) : adminView === "agenda" ? (
                    <div className="admin-card-list admin-agenda-day-list">
                        {dailyAgendaEntries.length
                            ? dailyAgendaEntries.map((entry) => entry.kind === "block" ? renderBlockCard(entry.block) : renderAdminAgendaClientRow(entry.appointment))
                            : <div className="admin-empty admin-empty--top">Nenhum agendamento ou bloqueio nesta data.</div>}
                    </div>
                ) : (
                    <div className="admin-card-list">
                        {weeklyAgendaEntries.length
                            ? weeklyAgendaEntries.map(renderAdminAgendaEntry)
                            : <div className="admin-empty admin-empty--top">Nenhum agendamento ou compromisso bloqueado nesta semana.</div>}
                    </div>
                )}
            </section>
        )
    );
}
