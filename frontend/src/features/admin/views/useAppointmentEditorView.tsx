import {formatDateForInput} from "../../../shared/domain";
import {ServicePicker} from "../../shared/ServicePicker";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditor} from "../hooks/useAppointmentEditor";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {formatAdminDate} from "../utils";

/** Desenha a edição de um agendamento. */
export function useAppointmentEditorView(admin: Pick<AdminSessionState, "adminServices"> & AppointmentEditorState & AppointmentEditor) {
    const {
        adminServices, appointmentConfirmation, appointmentEditError, cancelAppointment, confirmCancelAppointment,
        confirmDeleteAppointment, deleteConfirmedAppointmentFromHistory, deletingConfirmedAppointmentId,
        editAppointmentAvailableTimes, editAppointmentDate, editAppointmentTime, editCalendarMonth,
        editCanAnticipatePastDate, editSelectedService, editVisibleWeekDates, editWeekReferenceDate,
        getEditAppointmentMonthCells, isCancellingAdminAppointment, isSavingAppointment,
        moveEditAppointmentWeek, openEditAppointmentMonthCalendar, saveAppointmentChanges,
        selectedAdminAppointment, selectEditAppointmentDate, setAppointmentConfirmation,
        setAppointmentEditError, setEditAppointmentService, setEditAppointmentTime, setEditCalendarMonth, setSelectedAdminAppointment,
        setShowEditDateTimePicker, showEditDateTimePicker, showEditMonthCalendar,
    } = admin;

    const renderSelectedAppointmentEditor = () => selectedAdminAppointment ? (
                    <div className="admin-appointment-edit-backdrop admin-client-flow-backdrop">
                        <section className="admin-modal admin-appointment-edit-modal" role="region" aria-labelledby="admin-appointment-edit-title">
                            <div className="admin-modal__header"><div><h2 id="admin-appointment-edit-title">Editar agendamento</h2></div><button className="admin-modal__close" type="button" aria-label="Fechar edição do agendamento" onClick={() => setSelectedAdminAppointment(null)}>×</button></div>
                            <div className="admin-modal__body">
                                <div className="admin-edit-form">
                                    {editAppointmentDate >= formatDateForInput(new Date()) && (
                                        <div className="admin-edit-form__full">
                                            <ServicePicker
                                                variant="minimal"
                                                label="Serviço"
                                                placeholder={editSelectedService?.name}
                                                services={adminServices
                                                    .filter((service) => service.is_active || service.name === editSelectedService?.name)
                                                    .map((service) => ({id: Number(service.id), name: service.name}))}
                                                value={String(adminServices.find((service) => service.name === editSelectedService?.name)?.id ?? "")}
                                                onChange={(serviceId) => {
                                                    const service = adminServices.find((item) => String(item.id) === serviceId);
                                                    if (!service) return;
                                                    setEditAppointmentService(service.name);
                                                    setAppointmentEditError("");
                                                }}
                                            />
                                        </div>
                                    )}
                                    <div className="admin-edit-date-time admin-edit-form__full">
                                        <span className="admin-edit-date-time__label">Data e hora</span>

                                        <button
                                            type="button"
                                            className={`admin-edit-date-time__toggle${
                                                showEditDateTimePicker ? " is-open" : ""
                                            }`}
                                            onClick={() => {
                                                setShowEditDateTimePicker((current) => !current);
                                                setAppointmentEditError("");
                                            }}
                                        >
                                            <span className="admin-edit-date-time__icon" aria-hidden="true">
                                                📅
                                            </span>

                                            <div className="admin-edit-date-time__selected">
                                                <small>Data selecionada</small>
                                                <strong>
                                                    {editAppointmentDate
                                                        ? formatAdminDate(editAppointmentDate)
                                                        : "Escolha uma data"}
                                                </strong>

                                                <span className="admin-edit-date-time__time">
                                                    {editAppointmentDate < formatDateForInput(new Date())
                                                        ? "Manutenção antecipada · sem horário"
                                                        : editAppointmentTime
                                                        ? editAppointmentTime
                                                        : "Escolha o horário"}
                                                </span>
                                            </div>

                                            <span
                                                className="admin-edit-date-time__chevron"
                                                aria-hidden="true"
                                            >
                                                {showEditDateTimePicker ? "⌃" : "⌄"}
                                            </span>
                                        </button>

                                        {showEditDateTimePicker && (
                                            <div className="admin-edit-date-time__picker">
                                                <div className="admin-manual-week-picker">
                                                    <div className="admin-manual-week-picker__top">
                                                        <div className="admin-manual-week-picker__month">
                                                            <button
                                                                type="button"
                                                                onClick={openEditAppointmentMonthCalendar}
                                                                aria-label="Abrir calendário mensal"
                                                            >
                                                                📅
                                                            </button>

                                                            <strong>
                                                                {new Date(
                                                                    `${editWeekReferenceDate}T12:00:00`,
                                                                ).toLocaleDateString(
                                                                    "pt-BR",
                                                                    {
                                                                        month: "long",
                                                                        year: "numeric",
                                                                    },
                                                                )}
                                                            </strong>
                                                        </div>

                                                        <div className="admin-manual-week-picker__navs">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    moveEditAppointmentWeek(-1)
                                                                }
                                                                aria-label="Semana anterior"
                                                            >
                                                                ‹
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    moveEditAppointmentWeek(1)
                                                                }
                                                                aria-label="Próxima semana"
                                                            >
                                                                ›
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="admin-manual-week-days">
                                                        <div className="admin-manual-week-days__row admin-manual-week-days__row--four">
                                                            {editVisibleWeekDates
                                                                .slice(0, 4)
                                                                .map((date) => {
                                                                    const parsed =
                                                                        new Date(
                                                                            `${date}T12:00:00`,
                                                                        );
                                                                    const isPast =
                                                                        date <
                                                                        formatDateForInput(
                                                                            new Date(),
                                                                        );

                                                                    return (
                                                                        <button
                                                                            key={date}
                                                                            type="button"
                                                                            disabled={isPast && !editCanAnticipatePastDate}
                                                                            className={`admin-manual-week-day${
                                                                                editAppointmentDate ===
                                                                                date
                                                                                    ? " is-selected"
                                                                                    : ""
                                                                            }${
                                                                                isPast
                                                                                    ? " is-past"
                                                                                    : ""
                                                                            }`}
                                                                            onClick={() =>
                                                                                selectEditAppointmentDate(
                                                                                    date,
                                                                                )
                                                                            }
                                                                        >
                                                                            <span>
                                                                                {parsed
                                                                                    .toLocaleDateString(
                                                                                        "pt-BR",
                                                                                        {
                                                                                            weekday:
                                                                                                "short",
                                                                                        },
                                                                                    )
                                                                                    .replace(
                                                                                        ".",
                                                                                        "",
                                                                                    )}
                                                                            </span>
                                                                            <strong>
                                                                                {String(
                                                                                    parsed.getDate(),
                                                                                ).padStart(
                                                                                    2,
                                                                                    "0",
                                                                                )}
                                                                            </strong>
                                                                        </button>
                                                                    );
                                                                })}
                                                        </div>

                                                        <div className="admin-manual-week-days__row admin-manual-week-days__row--three">
                                                            {editVisibleWeekDates
                                                                .slice(4)
                                                                .map((date) => {
                                                                    const parsed =
                                                                        new Date(
                                                                            `${date}T12:00:00`,
                                                                        );
                                                                    const isPast =
                                                                        date <
                                                                        formatDateForInput(
                                                                            new Date(),
                                                                        );

                                                                    return (
                                                                        <button
                                                                            key={date}
                                                                            type="button"
                                                                            disabled={isPast && !editCanAnticipatePastDate}
                                                                            className={`admin-manual-week-day${
                                                                                editAppointmentDate ===
                                                                                date
                                                                                    ? " is-selected"
                                                                                    : ""
                                                                            }${
                                                                                isPast
                                                                                    ? " is-past"
                                                                                    : ""
                                                                            }`}
                                                                            onClick={() =>
                                                                                selectEditAppointmentDate(
                                                                                    date,
                                                                                )
                                                                            }
                                                                        >
                                                                            <span>
                                                                                {parsed
                                                                                    .toLocaleDateString(
                                                                                        "pt-BR",
                                                                                        {
                                                                                            weekday:
                                                                                                "short",
                                                                                        },
                                                                                    )
                                                                                    .replace(
                                                                                        ".",
                                                                                        "",
                                                                                    )}
                                                                            </span>
                                                                            <strong>
                                                                                {String(
                                                                                    parsed.getDate(),
                                                                                ).padStart(
                                                                                    2,
                                                                                    "0",
                                                                                )}
                                                                            </strong>
                                                                        </button>
                                                                    );
                                                                })}
                                                        </div>
                                                    </div>

                                                    {showEditMonthCalendar && (
                                                        <div className="admin-manual-month-calendar">
                                                            <div className="admin-manual-month-calendar__header">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setEditCalendarMonth(
                                                                            (current) =>
                                                                                new Date(
                                                                                    current.getFullYear(),
                                                                                    current.getMonth() -
                                                                                    1,
                                                                                    1,
                                                                                ),
                                                                        )
                                                                    }
                                                                >
                                                                    ‹
                                                                </button>

                                                                <strong>
                                                                    {editCalendarMonth.toLocaleDateString(
                                                                        "pt-BR",
                                                                        {
                                                                            month: "long",
                                                                            year: "numeric",
                                                                        },
                                                                    )}
                                                                </strong>

                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setEditCalendarMonth(
                                                                            (current) =>
                                                                                new Date(
                                                                                    current.getFullYear(),
                                                                                    current.getMonth() +
                                                                                    1,
                                                                                    1,
                                                                                ),
                                                                        )
                                                                    }
                                                                >
                                                                    ›
                                                                </button>
                                                            </div>

                                                            <div className="admin-manual-month-calendar__weekdays">
                                                                {[
                                                                    "DOM",
                                                                    "SEG",
                                                                    "TER",
                                                                    "QUA",
                                                                    "QUI",
                                                                    "SEX",
                                                                    "SÁB",
                                                                ].map((day) => (
                                                                    <span key={day}>
                                                                        {day}
                                                                    </span>
                                                                ))}
                                                            </div>

                                                            <div className="admin-manual-month-calendar__grid">
                                                                {getEditAppointmentMonthCells().map(
                                                                    (date, index) => {
                                                                        if (!date) {
                                                                            return (
                                                                                <span
                                                                                    className="is-empty"
                                                                                    key={`edit-empty-${index}`}
                                                                                />
                                                                            );
                                                                        }

                                                                        const isPast =
                                                                            date <
                                                                            formatDateForInput(
                                                                                new Date(),
                                                                            );

                                                                        return (
                                                                            <button
                                                                                type="button"
                                                                                key={date}
                                                                                disabled={isPast && !editCanAnticipatePastDate}
                                                                                className={`${
                                                                                    editAppointmentDate ===
                                                                                    date
                                                                                        ? "is-selected"
                                                                                        : ""
                                                                                }${
                                                                                    isPast
                                                                                        ? " is-past"
                                                                                        : ""
                                                                                }`}
                                                                                onClick={() =>
                                                                                    selectEditAppointmentDate(
                                                                                        date,
                                                                                    )
                                                                                }
                                                                            >
                                                                                {new Date(
                                                                                    `${date}T12:00:00`,
                                                                                ).getDate()}
                                                                            </button>
                                                                        );
                                                                    },
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className={`admin-edit-date-time__times${editAppointmentDate < formatDateForInput(new Date()) ? " is-anticipated" : ""}`}>
                                                    <div className="admin-edit-date-time__times-heading">
                                                        <strong>{editAppointmentDate < formatDateForInput(new Date()) ? "Manutenção antecipada" : "Horários disponíveis"}</strong>
                                                        <span>
                                                            {editSelectedService
                                                                ? `${editSelectedService.duration_minutes} min`
                                                                : ""}
                                                        </span>
                                                    </div>

                                                    {editAppointmentDate < formatDateForInput(new Date()) ? <div className="admin-manual-times__empty">Para registrar manutenção antecipada, não é necessário escolher horário.</div> : <div className="admin-manual-times">
                                                        {editAppointmentAvailableTimes.map(
                                                            (time) => (
                                                                <button
                                                                    key={time}
                                                                    type="button"
                                                                    className={
                                                                        editAppointmentTime ===
                                                                        time
                                                                            ? "is-selected"
                                                                            : ""
                                                                    }
                                                                    onClick={() => {
                                                                        setEditAppointmentTime(
                                                                            time,
                                                                        );
                                                                        setAppointmentEditError(
                                                                            "",
                                                                        );
                                                                    }}
                                                                >
                                                                    {time}
                                                                </button>
                                                            ),
                                                        )}
                                                    </div>}

                                                    {editAppointmentDate >= formatDateForInput(new Date()) && !editAppointmentAvailableTimes.length && (
                                                        <div className="admin-manual-times__empty">
                                                            Nenhum horário disponível
                                                            para este serviço neste dia.
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    {appointmentEditError && <p className="admin-reschedule__message admin-edit-form__full">{appointmentEditError}</p>}
                                    <div className="admin-edit-actions">
                                        <button className="save" type="button" disabled={isSavingAppointment} onClick={() => void saveAppointmentChanges()}>{isSavingAppointment ? "Salvando..." : editAppointmentDate < formatDateForInput(new Date()) ? "Confirmar manutenção antecipada" : "Salvar alterações"}</button>
                                        <button className="cancel" type="button" onClick={() => void cancelAppointment(selectedAdminAppointment)}>Cancelar agendamento</button>
                                        {(selectedAdminAppointment.status === "confirmed" ||
                                            selectedAdminAppointment.status === "pending") && (
                                            <button
                                                className="cancel"
                                                type="button"
                                                disabled={deletingConfirmedAppointmentId === selectedAdminAppointment.id}
                                                onClick={() => void deleteConfirmedAppointmentFromHistory(selectedAdminAppointment)}
                                            >
                                                {deletingConfirmedAppointmentId === selectedAdminAppointment.id ? "Excluindo..." : "Excluir agendamento"}
                                            </button>
                                        )}
                                        <button className="close" type="button" onClick={() => setSelectedAdminAppointment(null)}>Fechar</button>
                                    </div>
                                    {appointmentConfirmation?.appointment.id === selectedAdminAppointment.id && <div className="admin-appointment-confirmation" role="alertdialog" aria-label="Confirmar ação do agendamento">
                                        <p>{appointmentConfirmation.kind === "cancel" ? `Cancelar o agendamento de ${selectedAdminAppointment.client_name}? Ele permanecerá no histórico como cancelado.` : appointmentConfirmation.kind === "delete" ? `Excluir definitivamente o agendamento de ${selectedAdminAppointment.client_name} em ${formatAdminDate(selectedAdminAppointment.appointment_date)} às ${String(selectedAdminAppointment.start_time).slice(0, 5)}? Ele não ficará no histórico como cancelado.` : appointmentConfirmation.kind === "reopen" ? "Este atendimento está encerrado. Deseja reabri-lo como agendado na nova data? O estado anterior será preservado no histórico de auditoria." : "Confirmar ação?"}</p>
                                        <div><button type="button" disabled={isSavingAppointment || isCancellingAdminAppointment || deletingConfirmedAppointmentId === selectedAdminAppointment.id} onClick={() => setAppointmentConfirmation(null)}>Voltar</button><button type="button" disabled={isSavingAppointment || isCancellingAdminAppointment || deletingConfirmedAppointmentId === selectedAdminAppointment.id} onClick={() => {
                                            const confirmation = appointmentConfirmation;
                                            if (!confirmation) return;
                                            if (confirmation.kind === "cancel") void confirmCancelAppointment(selectedAdminAppointment);
                                            else if (confirmation.kind === "delete") void confirmDeleteAppointment(selectedAdminAppointment);
                                            else if (confirmation.kind === "reopen") {setAppointmentConfirmation(null); void saveAppointmentChanges(true);}
                                        }}>{appointmentConfirmation.kind === "cancel" ? (isCancellingAdminAppointment ? "Cancelando..." : "Confirmar cancelamento") : appointmentConfirmation.kind === "delete" ? (deletingConfirmedAppointmentId === selectedAdminAppointment.id ? "Excluindo..." : "Excluir agendamento") : "Reabrir e salvar"}</button></div>
                                    </div>}
                                </div>
                            </div>
                        </section>
                    </div>
    ) : null;

    return {
        renderSelectedAppointmentEditor,
    };
}

export type AppointmentEditorView = ReturnType<typeof useAppointmentEditorView>;
