import {useEffect, useRef} from "react";
import {parseLocalDate} from "../../../shared/calendar";
import {formatCurrency} from "../../../shared/domain";
import {isClientBookingDateBlocked} from "../bookingDateRules";
import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Escolha de data e horário. */
export function BookingModal({site}: {site: PublicSiteModel}) {
    const {
        availableTimes, bookingError, bookingStep, calendarMonth, cancelEditingClientAppointment, closeBooking,
        confirmBooking, editingClientAppointment, getMonthCalendarCells, isCancellingClientAppointment,
        isConfirmingBooking, isLoadingAppointments, moveBookingWeek, moveCalendarMonth, openMonthCalendar,
        referralDiscountAppliesToCurrentBooking, selectBookingDate, selectedDate,
        selectedService, selectedServiceDiscountedPriceCents, selectedTime, setBookingError, setSelectedTime, showMonthCalendar,
        today, visibleWeekDates, weekReferenceDate,
    } = site;

    // O calendário abre abaixo dos serviços: ao escolher um, leva a tela até ele.
    const calendarRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (bookingStep === 2) calendarRef.current?.scrollIntoView({behavior: "smooth", block: "start"});
    }, [bookingStep, selectedService]);

    return (
        bookingStep === 2 && <div ref={calendarRef} className="booking-modal">
            <div className="booking-modal__content">
                <button
                    className="booking-modal__close"
                    type="button"
                    onClick={closeBooking}
                    aria-label="Fechar agenda"
                >
                    ×
                </button>

                <span className="section-label">
                {editingClientAppointment ? "Editar agendamento" : "Escolha data e horário"}
            </span>
                <h3>
                    {editingClientAppointment ? "Escolha o novo dia e horário" : "Quando fica melhor para você?"}
                </h3>

                {editingClientAppointment && (
                    <div className="client-edit-current">
                        <span>Agendamento atual</span>
                        <strong>
                            {new Date(`${editingClientAppointment.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}
                            {" às "}
                            {String(editingClientAppointment.start_time).slice(0, 5)}
                        </strong>
                    </div>
                )}

                <div className="client-week-picker">
                    <div className="client-week-picker__top">
                        <div className="client-week-picker__month">
                            <strong>
                                {parseLocalDate(selectedDate || weekReferenceDate).toLocaleDateString("pt-BR", {
                                    month: "long",
                                    year: "numeric",
                                })}
                            </strong>
                            <button
                                className="client-week-picker__calendar-button"
                                type="button"
                                onClick={openMonthCalendar}
                                aria-label="Abrir calendário do mês"
                            >
                                📅
                            </button>
                        </div>

                        <div className="client-week-picker__navs">
                            <button
                                className="client-week-picker__nav"
                                type="button"
                                onClick={() => moveBookingWeek(-1)}
                                aria-label="Semana anterior"
                            >
                                ‹
                            </button>
                            <button
                                className="client-week-picker__nav"
                                type="button"
                                onClick={() => moveBookingWeek(1)}
                                aria-label="Próxima semana"
                            >
                                ›
                            </button>
                        </div>
                    </div>

                    {showMonthCalendar && (
                        <div className="client-month-calendar">
                            <div className="client-month-calendar__header">
                                <button
                                    className="client-week-picker__nav"
                                    type="button"
                                    onClick={() => moveCalendarMonth(-1)}
                                    aria-label="Mês anterior"
                                >
                                    ‹
                                </button>
                                <strong>
                                    {calendarMonth.toLocaleDateString("pt-BR", {
                                        month: "long",
                                        year: "numeric",
                                    })}
                                </strong>
                                <button
                                    className="client-week-picker__nav"
                                    type="button"
                                    onClick={() => moveCalendarMonth(1)}
                                    aria-label="Próximo mês"
                                >
                                    ›
                                </button>
                            </div>

                            <div className="client-month-calendar__weekdays">
                                {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => (
                                    <span key={day}>{day}</span>
                                ))}
                            </div>

                            <div className="client-month-calendar__grid">
                                {getMonthCalendarCells().map((date, index) => {
                                    if (!date) {
                                        return <span className="client-month-calendar__day is-empty" key={`empty-${index}`}/>;
                                    }

                                    const isPast = date < today;
                                    const isBlocked = isClientBookingDateBlocked(date);

                                    return (
                                        <button
                                            key={date}
                                            type="button"
                                            disabled={isPast || isBlocked}
                                            aria-label={isBlocked ? `${parseLocalDate(date).toLocaleDateString("pt-BR")}: indisponível para agendamento` : undefined}
                                            className={[
                                                "client-month-calendar__day",
                                                date === selectedDate ? "is-selected" : "",
                                                isPast ? "is-past" : "",
                                                isBlocked ? "is-blocked" : "",
                                            ].filter(Boolean).join(" ")}
                                            onClick={() => selectBookingDate(date)}
                                        >
                                            {parseLocalDate(date).getDate()}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="client-week-days">
                        {[
                            {dates: visibleWeekDates.slice(0, 4), rowClass: "client-week-days__row--four"},
                            {dates: visibleWeekDates.slice(4, 7), rowClass: "client-week-days__row--three"},
                        ].map((row, rowIndex) => (
                            <div
                                className={`client-week-days__row ${row.rowClass}`}
                                key={`week-row-${rowIndex}`}
                            >
                                {row.dates.map((date) => {
                                    const parsed = parseLocalDate(date);
                                    const isPast = date < today;
                                    const isBlocked = isClientBookingDateBlocked(date);

                                    return (
                                        <button
                                            key={date}
                                            type="button"
                                            disabled={isPast || isBlocked}
                                            aria-label={isBlocked ? `${parseLocalDate(date).toLocaleDateString("pt-BR")}: indisponível para agendamento` : undefined}
                                            className={[
                                                "client-week-day",
                                                date === selectedDate ? "is-selected" : "",
                                                isPast ? "is-past" : "",
                                                isBlocked ? "is-blocked" : "",
                                            ].filter(Boolean).join(" ")}
                                            onClick={() => selectBookingDate(date)}
                                        >
                                        <span>
                                            {parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}
                                        </span>
                                            <strong>
                                                {parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}
                                            </strong>
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                    </div>

                    <div className="client-week-times">
                        <p className="client-week-times__title">
                            {selectedDate
                                ? `Horários disponíveis em ${parseLocalDate(selectedDate).toLocaleDateString("pt-BR")}`
                                : "Escolha um dia"}
                        </p>

                        {bookingError && <p className="booking-modal__error">{bookingError}</p>}

                        {isLoadingAppointments ? (
                            <p>Carregando horários disponíveis...</p>
                        ) : selectedDate && availableTimes.length > 0 ? (
                            <div className="booking-times">
                                {availableTimes.map((time) => (
                                    <button
                                        key={time}
                                        className={
                                            selectedTime === time
                                                ? "booking-time booking-time--selected"
                                                : "booking-time"
                                        }
                                        type="button"
                                        onClick={() => {
                                            setSelectedTime(time);
                                            setBookingError("");
                                        }}
                                    >
                                        {time}
                                    </button>
                                ))}
                            </div>
                        ) : selectedDate ? (
                            <div className="booking-times__empty">
                                <strong>Nenhum horário disponível neste dia.</strong>
                                <span>Toque em outro dia da semana para consultar os horários.</span>
                            </div>
                        ) : null}
                    </div>

                    <div className="client-edit-actions">
                        {selectedTime && referralDiscountAppliesToCurrentBooking && selectedServiceDiscountedPriceCents !== null && (
                            <p className="booking-modal__discount">
                                30% de desconto por indicação: {formatCurrency(selectedServiceDiscountedPriceCents)}
                            </p>
                        )}
                        <button
                            className="booking-modal__button primary-action"
                            type="button"
                            disabled={!selectedDate || !selectedTime || isConfirmingBooking}
                            onClick={() => void confirmBooking()}
                        >
                            {isConfirmingBooking
                                ? "Salvando..."
                                : editingClientAppointment
                                    ? "Salvar novo dia e horário"
                                    : "Confirmar agendamento"}
                        </button>

                        {editingClientAppointment && (
                            <button
                                className="client-edit-cancel"
                                type="button"
                                disabled={isCancellingClientAppointment}
                                onClick={() => void cancelEditingClientAppointment()}
                            >
                                {isCancellingClientAppointment ? "Cancelando..." : "Cancelar agendamento"}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
