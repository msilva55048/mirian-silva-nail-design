export const adminEnhancementSectionsAndDatesStyles = `
.admin-section-heading {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    align-items: flex-end;
    padding: 18px 20px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: #fff;
}
.admin-section-heading h2 { margin: 0 0 5px; }
.admin-section-heading p { margin: 0; color: #80666e; }
.admin-section-date-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.admin-section-date-controls button {
    border: 1px solid #cdb0b9;
    border-radius: 10px;
    padding: 10px 13px;
    background: #fcf0f2;
    color: #6d3445;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}
.admin-section-date-controls input {
    border: 1px solid #d7c0c7;
    border-radius: 10px;
    padding: 10px 12px;
    font: inherit;
}
.admin-section-date-controls--agenda {
    align-items: stretch;
}
.admin-agenda-date-picker {
    position: relative;
    flex: 1 1 260px;
    min-width: 220px;
}
.admin-agenda-date-picker__trigger {
    width: 100%;
    min-height: 58px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 16px !important;
    text-align: left;
    border-radius: 16px !important;
}
.admin-agenda-date-picker__trigger.is-open {
    border-color: #b76f86;
    background: #f8e3e9;
}
.admin-agenda-date-picker__trigger-text {
    display: grid;
    gap: 4px;
    min-width: 0;
}
.admin-agenda-date-picker__trigger-text small {
    color: #8e6b76;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
}
.admin-agenda-date-picker__trigger-text strong {
    color: #5b3744;
    font-size: 0.98rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
}
.admin-agenda-date-picker__chevron {
    color: #8b5366;
    font-size: 1rem;
    line-height: 1;
}
.admin-agenda-date-picker__panel {
    position: absolute;
    top: calc(100% + 10px);
    left: 0;
    z-index: 40;
    width: min(620px, calc(100vw - 48px));
    max-width: 100%;
    display: grid;
    gap: 16px;
    padding: 18px;
    border: 1px solid #ead9de;
    border-radius: 24px;
    background: #fff;
    box-shadow: 0 18px 40px rgba(83, 48, 58, 0.14);
}
.admin-agenda-date-picker__panel-header {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: flex-start;
}
.admin-agenda-date-picker__month {
    display: flex;
    align-items: center;
    gap: 10px;
}
.admin-agenda-date-picker__month strong {
    color: #5b3944;
    font-size: 1rem;
    text-transform: capitalize;
}
.admin-agenda-date-picker__month button,
.admin-agenda-date-picker__panel-navs button {
    width: 44px;
    height: 44px;
    padding: 0 !important;
    border-radius: 14px !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.admin-agenda-date-picker__panel-navs {
    display: flex;
    gap: 8px;
}
.admin-agenda-date-picker__week-days {
    display: grid;
    gap: 10px;
}
.admin-agenda-date-picker__week-days .client-week-day {
    min-height: 78px;
}
@media (max-width: 640px) {
    .admin-agenda-date-picker {
        flex-basis: 100%;
        min-width: 0;
    }

    .admin-agenda-date-picker__panel {
        width: min(calc(100vw - 36px), 100%);
        padding: 16px;
    }

    .admin-agenda-date-picker__panel-header {
        flex-direction: column;
        align-items: stretch;
    }

    .admin-agenda-date-picker__month,
    .admin-agenda-date-picker__panel-navs {
        justify-content: space-between;
    }
}

/* Na tela Agendamentos o calendário faz parte do fluxo da página.
   Isso evita que ele fique por cima dos horários disponíveis. */
.admin-agenda-date-picker.is-inline {
    position: static;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    flex: 1 1 100%;
    box-sizing: border-box;
}

.admin-agenda-date-picker.is-inline .admin-agenda-date-picker__panel {
    position: static;
    top: auto;
    left: auto;
    z-index: auto;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
}

.admin-card-list {
    display: grid;
    gap: 13px;
}
.admin-day-group {
    display: grid;
    gap: 11px;
}
.admin-day-group__title {
    margin: 8px 0 0;
    padding: 11px 14px;
    border-radius: 12px;
    background: #efe3e7;
    color: #5e3542;
    text-transform: capitalize;
}
`;
