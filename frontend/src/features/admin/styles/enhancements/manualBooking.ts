export const adminEnhancementManualBookingStyles = `
.admin-manual-booking {
    display: grid;
    gap: 14px;
    margin-top: 18px;
}

.admin-manual-booking__section {
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr);
    gap: 14px;
    padding: 18px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: #fff;
}

.admin-manual-booking__step {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--color-primary-action);
    color: #fff;
    font-size: .78rem;
    font-weight: 900;
}

.admin-manual-booking__content { min-width: 0; }
.admin-manual-booking__content h3 { margin: 0; color: #4d363e; }
.admin-manual-booking__content > p { margin: 6px 0 14px; color: #80666e; font-size: .84rem; }

.admin-manual-booking__service,
.admin-client-picker > input {
    width: 100%; box-sizing: border-box; border: 1px solid #dbc5cc; border-radius: 13px;
    padding: 12px 13px; background: #fff; color: #35272c; font: inherit;
}

.admin-client-picker { position: relative; }
.admin-client-picker__results {
    position: absolute; z-index: 20; top: calc(100% + 7px); left: 0; right: 0; max-height: 300px;
    overflow: auto; border: 1px solid #dbc5cc; border-radius: 14px; padding: 6px; background: #fff;
    box-shadow: 0 16px 40px rgba(83,48,58,.14);
}
.admin-client-picker__results button {
    width: 100%; display: grid; grid-template-columns: 42px minmax(0, 1fr); gap: 10px; align-items: center;
    border: 0; border-radius: 11px; padding: 9px; background: transparent; color: #4d363e; text-align: left; cursor: pointer;
}
.admin-client-picker__results button:hover { background: #f2e1e8; }
.admin-client-picker__results strong, .admin-client-picker__results small { display: block; }
.admin-client-picker__results small { margin-top: 3px; color: #8a7078; }
.admin-client-picker__avatar {
    width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%;
    background: #f1e2e7; color: #7a4052; font-size: .72rem; font-weight: 900;
}
.admin-client-picker__empty { padding: 14px; color: #80666e; text-align: center; }

.admin-selected-client {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px;
    padding: 13px 14px; border: 1px solid #e2ccd3; border-radius: 14px; background: #faf5f7;
}
.admin-selected-client span, .admin-selected-client strong, .admin-selected-client small { display: block; }
.admin-selected-client span { color: #9a6c79; font-size: .68rem; font-weight: 900; text-transform: uppercase; }
.admin-selected-client strong { margin-top: 4px; color: #4d363e; }
.admin-selected-client small { margin-top: 3px; color: #80666e; }
.admin-selected-client button {
    border: 1px solid #cdb0b9; border-radius: 10px; padding: 8px 11px; background: #fff; color: #6d3445;
    font: inherit; font-weight: 850; cursor: pointer;
}
.admin-selected-client button:disabled {
    opacity: .55;
    cursor: not-allowed;
}
.admin-appointment-search-client {
    margin-top: 10px;
}

.admin-manual-week-picker { display: grid; gap: 12px; }
.admin-manual-week-picker__top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.admin-manual-week-picker__month, .admin-manual-week-picker__navs { display: flex; align-items: center; gap: 8px; }
.admin-manual-week-picker__month strong { color: #4d363e; text-transform: capitalize; }
.admin-manual-week-picker__month button, .admin-manual-week-picker__navs button {
    width: 40px; height: 40px; border: 1px solid #d1b5be; border-radius: 11px; background: #fff;
    color: #6d3445; font: inherit; font-weight: 900; cursor: pointer;
}

.admin-manual-week-days { display: grid; gap: 6px; }
.admin-manual-week-days__row { display: grid; gap: 6px; }
.admin-manual-week-days__row--four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.admin-manual-week-days__row--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.admin-manual-week-day {
    min-width: 0; border: 1px solid #d6c1c7; border-radius: 12px; padding: 9px 5px; background: #fff;
    color: #5d464d; font: inherit; cursor: pointer;
}
.admin-manual-week-day span, .admin-manual-week-day strong { display: block; }
.admin-manual-week-day span { color: #8a7078; font-size: .66rem; font-weight: 850; text-transform: capitalize; }
.admin-manual-week-day strong { margin-top: 3px; font-size: .9rem; }
.admin-manual-week-day.is-selected {
    border-color: #9a5368; background: #efd5dc; color: #6d3445; box-shadow: 0 0 0 2px rgba(154,83,104,.12);
}
.admin-manual-week-day.is-past { opacity: .38; cursor: not-allowed; }

.admin-manual-month-calendar { border: 1px solid #eadde1; border-radius: 16px; padding: 13px; background: #fff; }
.admin-manual-month-calendar__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.admin-manual-month-calendar__header strong { color: #4d363e; text-transform: capitalize; }
.admin-manual-month-calendar__header button {
    width: 36px; height: 36px; border: 1px solid #d1b5be; border-radius: 9px; background: #fff; color: #6d3445; cursor: pointer;
}
.admin-manual-month-calendar__weekdays, .admin-manual-month-calendar__grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; }
.admin-manual-month-calendar__weekdays span { padding: 4px 0; color: #9a7a84; font-size: .65rem; font-weight: 900; text-align: center; }
.admin-manual-month-calendar__grid button { aspect-ratio: 1; border: 0; border-radius: 9px; background: #f2e1e8; color: #5d464d; cursor: pointer; }
.admin-manual-month-calendar__grid button.is-selected { background: var(--color-primary-action); color: #fff; font-weight: 900; }
.admin-manual-month-calendar__grid button.is-past { opacity: .3; cursor: not-allowed; }
.admin-manual-month-calendar__grid .is-empty { visibility: hidden; }

.admin-manual-times { display: grid; grid-template-columns: repeat(auto-fit, minmax(68px, 1fr)); gap: 7px; }
.admin-manual-times button {
    min-height: 38px; border: 1px solid #d6c1c7; border-radius: 10px; background: #fcf0f2; color: #5d464d;
    font: inherit; font-size: .82rem; font-weight: 850; cursor: pointer;
}
.admin-manual-times button.is-selected { border-color: #9a5368; background: var(--color-primary-action); color: #fff; }
.admin-manual-times__empty { padding: 14px; border-radius: 12px; background: #faf5f7; color: #80666e; text-align: center; }

.admin-manual-booking__summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.admin-manual-booking__summary div { min-width: 0; padding: 12px; border-radius: 12px; background: #faf5f7; }
.admin-manual-booking__summary span, .admin-manual-booking__summary strong { display: block; }
.admin-manual-booking__summary span { margin-bottom: 4px; color: #9a707c; font-size: .68rem; font-weight: 850; text-transform: uppercase; }
.admin-manual-booking__summary strong { overflow-wrap: anywhere; color: #4d363e; font-size: .82rem; }
.admin-manual-booking__actions { display: flex; gap: 10px; }

@media (max-width: 760px) {
    .admin-manual-booking__section { grid-template-columns: 1fr; }
    .admin-manual-booking__step { width: 32px; height: 32px; }
    .admin-manual-booking__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 520px) {
    .admin-manual-week-picker__top { align-items: flex-start; flex-direction: column; }
    .admin-manual-week-picker__navs { width: 100%; justify-content: flex-end; }
    .admin-manual-booking__summary { grid-template-columns: 1fr; }
    .admin-manual-booking__actions { flex-direction: column; }
}
`;
