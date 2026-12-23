export const adminClientScheduledMetricStyles = `
@media (max-width: 620px) {
    .admin-client-card__metrics {
        gap: 7px;
    }

    .admin-client-card__metrics div {
        padding: 9px 8px;
    }

    .admin-client-card__metrics span {
        font-size: .61rem;
        line-height: 1.2;
    }

    .admin-client-card__metrics strong {
        font-size: .9rem;
    }
}

/* Cards compactos expansíveis — Agenda do dia/semana/mês e Clientes */
.admin-booking-card--collapsible,
.admin-client-card--collapsible {
    position: relative;
    cursor: pointer;
}

.admin-payment-control {
    position: absolute;
    top: 13px;
    right: 14px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 7px;
}

.admin-payment-control small {
    font-size: .68rem;
    font-weight: 900;
    line-height: 1;
    white-space: nowrap;
}

.admin-payment-control.is-unpaid small {
    color: #a43f4b;
}

.admin-payment-control.is-paid small {
    color: #24734a;
}

.admin-payment-control button {
    position: relative;
    width: 48px;
    height: 27px;
    flex: 0 0 48px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: #c93442;
    box-shadow: inset 0 0 0 1px rgba(91, 24, 34, .12);
    cursor: pointer;
    transition: background .18s ease, opacity .18s ease;
}

.admin-payment-control.is-paid button {
    background: #2e9a61;
}

.admin-payment-control button span {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 21px;
    height: 21px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 2px 7px rgba(52, 28, 35, .25);
    transition: transform .18s ease;
}

.admin-payment-control.is-paid button span {
    transform: translateX(21px);
}

.admin-payment-control button:focus-visible {
    outline: 3px solid rgba(109, 52, 69, .2);
    outline-offset: 2px;
}

.admin-payment-control button:disabled {
    opacity: .55;
    cursor: wait;
}

.admin-booking-card__top {
    padding-top: 34px;
}

.admin-booking-card--collapsible:focus-visible,
.admin-client-card--collapsible:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .18);
    outline-offset: 2px;
}

.admin-booking-card__compact-date,
.admin-client-card__compact-date {
    margin-top: 12px;
    padding: 11px 13px;
    border-radius: 12px;
    background: #faf5f7;
}

.admin-booking-card__compact-date span,
.admin-client-card__compact-date span {
    display: block;
    color: #8a7078;
    font-size: .7rem;
    font-weight: 800;
    text-transform: uppercase;
}

.admin-booking-card__compact-date strong,
.admin-client-card__compact-date strong {
    display: block;
    margin-top: 4px;
    color: #4d363e;
    font-size: .88rem;
}

.admin-booking-card__details--expanded {
    margin-top: 12px;
}

.admin-client-card__compact-summary {
    display: grid;
    gap: 12px;
}

.admin-client-card__compact-main {
    min-width: 0;
}

.admin-client-card__compact-main h3 {
    margin: 4px 0 0;
    color: #35272c;
    font-size: 1rem;
    overflow-wrap: anywhere;
}

.admin-client-card__compact-time {
    display: block;
    color: #8f3f58;
    font-size: 1.05rem;
    font-weight: 900;
}

.admin-client-card--collapsible:not(.is-expanded) {
    padding: 14px 16px;
}

.admin-client-card--collapsible.is-expanded {
    cursor: default;
}

@media (max-width: 620px) {
    .admin-booking-card--collapsible:not(.is-expanded),
    .admin-client-card--collapsible:not(.is-expanded) {
        padding: 14px;
    }

    .admin-booking-card__top {
        align-items: flex-start;
        gap: 10px;
    }

    .admin-booking-card__compact-date,
    .admin-client-card__compact-date {
        margin-top: 10px;
        padding: 10px 12px;
    }

    .admin-client-card__compact-summary {
        gap: 10px;
    }

    .admin-payment-control {
        top: 11px;
        right: 11px;
    }
}

`;
