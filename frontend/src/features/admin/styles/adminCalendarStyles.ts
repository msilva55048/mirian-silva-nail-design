export const adminSevenDaysOnlyStyles = `
/* Apenas ADM > Agendamentos */
.admin-agenda-date-picker__week-days--seven {
    display: grid !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 3px !important;
    width: 100% !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day {
    width: 100% !important;
    min-width: 0 !important;
    padding: 8px 2px !important;
    border-radius: 10px !important;
    box-sizing: border-box !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day span {
    font-size: .68rem !important;
    white-space: nowrap;
}

.admin-agenda-date-picker__week-days--seven .client-week-day strong {
    margin-top: 2px !important;
    font-size: .74rem !important;
    white-space: nowrap;
}

/* Mesmo destaque visual usado no painel da cliente. */
.admin-agenda-date-picker__week-days--seven .client-week-day.is-selected,
.admin-manual-week-days--seven .admin-manual-week-day.is-selected {
    border-color: #9a5368 !important;
    background: #f7e9ed !important;
    color: #6d3445 !important;
    box-shadow: 0 0 0 2px rgba(154, 83, 104, .12) !important;
}
.admin-manual-week-days--seven .admin-manual-week-day.is-selected {
    background: #efd5dc !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day.is-selected span,
.admin-manual-week-days--seven .admin-manual-week-day.is-selected span {
    color: #9a5368 !important;
}

/* Apenas ADM > Novo agendamento */
.admin-manual-week-days--seven {
    display: grid !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 3px !important;
    width: 100% !important;
}

.admin-manual-week-days--seven .admin-manual-week-day {
    width: 100% !important;
    min-width: 0 !important;
    padding: 8px 2px !important;
    border-radius: 10px !important;
    box-sizing: border-box !important;
}

.admin-manual-week-days--seven .admin-manual-week-day span {
    font-size: .68rem !important;
    white-space: nowrap;
}

.admin-manual-week-days--seven .admin-manual-week-day strong {
    margin-top: 2px !important;
    font-size: .76rem !important;
    white-space: nowrap;
}

@media (max-width: 420px) {
    .admin-agenda-date-picker__week-days--seven,
    .admin-manual-week-days--seven {
        gap: 2px !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day,
    .admin-manual-week-days--seven .admin-manual-week-day {
        padding: 7px 1px !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day span,
    .admin-manual-week-days--seven .admin-manual-week-day span {
        font-size: .55rem !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day strong,
    .admin-manual-week-days--seven .admin-manual-week-day strong {
        font-size: .68rem !important;
    }
}
`;

export const adminAgendaMonthSameSizeStyles = `
/* Calendário mensal de Agendamentos com o mesmo envelope útil do Novo agendamento. */
.admin-agenda-month-calendar--same-as-manual {
    width: calc(100% - 36px) !important;
    max-width: calc(100% - 36px) !important;
    min-width: 0 !important;
    margin: 0 auto !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__header,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__weekdays,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid {
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    box-sizing: border-box !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__weekdays,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid {
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 5px !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid button {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    padding: 0 !important;
    box-sizing: border-box !important;
    aspect-ratio: 1 / 1 !important;
}

@media (max-width: 520px) {
    .admin-agenda-month-calendar--same-as-manual {
        width: calc(100% - 36px) !important;
        max-width: calc(100% - 36px) !important;
    }
}
`;

export const adminMatchedCalendarAndWeekStyles = `
/* Agendamentos e Novo agendamento: calendário mensal exatamente do mesmo tamanho. */
.admin-month-calendar--same-size {
    width: min(320px, calc(100vw - 92px)) !important;
    max-width: 100% !important;
    min-width: 0 !important;
    margin: 12px auto 0 !important;
    box-sizing: border-box !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__header,
.admin-month-calendar--same-size .admin-manual-month-calendar__weekdays,
.admin-month-calendar--same-size .admin-manual-month-calendar__grid {
    width: 100% !important;
    min-width: 0 !important;
    box-sizing: border-box !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__weekdays,
.admin-month-calendar--same-size .admin-manual-month-calendar__grid {
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 5px !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__grid button {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    padding: 0 !important;
    aspect-ratio: 1 / 1 !important;
    box-sizing: border-box !important;
}

/* Os 7 dias ficam abaixo do calendário e um pouco maiores, como no formato anterior. */
.admin-manual-week-days--seven {
    width: 100% !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 4px !important;
    margin-top: 14px !important;
}

.admin-manual-week-days--seven .admin-manual-week-day {
    min-width: 0 !important;
    min-height: 76px !important;
    padding: 9px 2px !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    border-radius: 12px !important;
    box-sizing: border-box !important;
}

.admin-manual-week-days--seven .admin-manual-week-day span {
    font-size: .60rem !important;
    line-height: 1.1 !important;
    white-space: nowrap !important;
}

.admin-manual-week-days--seven .admin-manual-week-day strong {
    margin-top: 6px !important;
    font-size: .78rem !important;
    line-height: 1.1 !important;
    white-space: nowrap !important;
}

@media (max-width: 390px) {
    .admin-month-calendar--same-size {
        width: min(300px, calc(100vw - 84px)) !important;
    }

    .admin-manual-week-days--seven {
        gap: 3px !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day {
        min-height: 70px !important;
        padding: 8px 1px !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day span {
        font-size: .56rem !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day strong {
        font-size: .72rem !important;
    }
}
`;
