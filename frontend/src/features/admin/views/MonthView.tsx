import {formatDateForInput} from "../../../shared/domain";
import {historyCutoff, waitsForHistory} from "../adminHistory";
import {mergeAdminAgendaItems} from "../adminAgendaBlocks";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {formatAdminDate} from "../utils";

/** Agenda do mês. */
export function MonthView({admin}: {admin: AdminPanelModel}) {
    const {
        addMonthsToAgendaMonth, isLoading, isLoadingHistory, monthlyAgendaMonth, monthlyAgendaAppointments, monthlyAgendaDates,
        monthlyAgendaMonthLabel, monthlyPersonalBlocksByDate, renderAdminAgendaEntry, setMonthlyAgendaMonth,
    } = admin;

    return (
        <section className="admin-month-agenda">
            <div className="admin-month-agenda__header">
                <div>
                    <span>Agenda mensal</span>
                    <strong>{monthlyAgendaMonthLabel}</strong>
                </div>

                <div className="admin-month-agenda__nav">
                    <button
                        type="button"
                        aria-label="Mês anterior"
                        onClick={() =>
                            setMonthlyAgendaMonth((current) =>
                                addMonthsToAgendaMonth(current, -1),
                            )
                        }
                    >
                        ←
                    </button>

                    <button
                        className="admin-month-agenda__today"
                        type="button"
                        onClick={() =>
                            setMonthlyAgendaMonth(
                                formatDateForInput(new Date()).slice(0, 7),
                            )
                        }
                    >
                        Mês atual
                    </button>

                    <button
                        type="button"
                        aria-label="Próximo mês"
                        onClick={() =>
                            setMonthlyAgendaMonth((current) =>
                                addMonthsToAgendaMonth(current, 1),
                            )
                        }
                    >
                        →
                    </button>
                </div>
            </div>

            {isLoading || waitsForHistory(isLoadingHistory, `${monthlyAgendaMonth}-01`, historyCutoff(new Date())) ? (
                <div className="admin-loading">Carregando...</div>
            ) : monthlyAgendaDates.length ? (
                <div className="admin-month-agenda__days">
                    {monthlyAgendaDates.map((date) => (
                        <section className="admin-month-agenda__day" key={date}>
                            <div className="admin-month-agenda__day-header">
                                <strong>{formatAdminDate(date)}</strong>
                            </div>

                            <div className="admin-card-list">
                                {mergeAdminAgendaItems(
                                    monthlyAgendaAppointments.filter((appointment) => appointment.appointment_date === date),
                                    monthlyPersonalBlocksByDate.filter((block) => block.block_date === date),
                                ).map(renderAdminAgendaEntry)}
                            </div>
                        </section>
                    ))}
                </div>
            ) : (
                <div className="admin-empty">
                    Nenhum agendamento ou compromisso bloqueado neste mês.
                </div>
            )}
        </section>
    );
}
