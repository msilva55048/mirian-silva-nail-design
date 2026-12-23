export const clientAccountWeekAndMonthPickerStyles = `
.client-week-picker {
    display: grid;
    gap: 14px;
    margin-top: 14px;
}
.client-week-picker__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}
.client-week-picker__month {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #4d363e;
    font-weight: 900;
    text-transform: capitalize;
}
.client-week-picker__calendar-button,
.client-week-picker__nav {
    border: 1px solid #d1b5be;
    border-radius: 11px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-week-picker__calendar-button {
    padding: 9px 12px;
}
.client-week-picker__nav {
    width: 40px;
    height: 40px;
    padding: 0;
    font-size: 1.15rem;
}
.client-week-picker__navs {
    display: flex;
    gap: 7px;
}
.client-week-days {
    display: grid;
    gap: 6px;
    width: 100%;
    padding: 2px 1px 5px;
    overflow: visible;
}
.client-week-days__row {
    display: grid;
    gap: 6px;
    width: 100%;
}
.client-week-days__row--four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
}
.client-week-days__row--three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}
.client-week-day {
    width: 100%;
    min-width: 0;
    border: 1px solid #e0d0d5;
    border-radius: 12px;
    padding: 8px 5px;
    background: #fff;
    color: #5d464d;
    text-align: center;
    font: inherit;
    cursor: pointer;
}
.client-week-day strong,
.client-week-day span {
    display: block;
}
.client-week-day span {
    font-size: .66rem;
    font-weight: 850;
    text-transform: capitalize;
    color: #8a7078;
}
.client-week-day strong {
    margin-top: 3px;
    font-size: .88rem;
}
.client-week-day.is-selected {
    border-color: #9a5368;
    background: #f7e9ed;
    color: #6d3445;
    box-shadow: 0 0 0 2px rgba(154,83,104,.12);
}
.client-week-day.is-selected span {
    color: #9a5368;
}
.client-week-day.is-past {
    opacity: .42;
    cursor: not-allowed;
}
.client-week-times {
    display: grid;
    gap: 8px;
}
.client-week-times__title {
    margin: 0;
    color: #4d363e;
    font-size: .84rem;
    font-weight: 900;
}
.client-week-times .booking-times {
    gap: 6px;
    grid-template-columns: repeat(auto-fit, minmax(62px, 1fr));
}
.client-week-times .booking-time {
    min-height: 36px;
    padding: 9px 8px;
    border-radius: 10px;
    font-size: .82rem;
}
.client-month-calendar {
    border: 1px solid #eadde1;
    border-radius: 18px;
    padding: 14px;
    background: #fff;
}
.client-month-calendar__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
}
.client-month-calendar__header strong {
    color: #4d363e;
    text-transform: capitalize;
}
.client-month-calendar__grid,
.client-month-calendar__weekdays {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 5px;
}
.client-month-calendar__weekdays span {
    padding: 4px 0;
    color: #9a7a84;
    font-size: .68rem;
    font-weight: 900;
    text-align: center;
    text-transform: uppercase;
}
.client-month-calendar__day {
    aspect-ratio: 1;
    border: 0;
    border-radius: 10px;
    background: #faf5f7;
    color: #5d464d;
    font: inherit;
    font-size: .78rem;
    cursor: pointer;
}
.client-month-calendar__day.is-selected {
    background: #8f3f58;
    color: #fff;
    font-weight: 900;
}
.client-month-calendar__day.is-past {
    opacity: .3;
    cursor: not-allowed;
}
.client-week-day.is-blocked,
.client-month-calendar__day.is-blocked {
    position: relative;
    background: #fff1f2;
    color: #79565e;
    cursor: not-allowed;
    opacity: 1;
}
.client-week-day.is-blocked::after,
.client-month-calendar__day.is-blocked::after {
    content: "X";
    position: absolute;
    top: 2px;
    right: 4px;
    color: #dc2626;
    font-size: 12px;
    font-weight: 900;
    line-height: 1;
}
.client-month-calendar__day.is-empty {
    visibility: hidden;
}
@media (max-width: 700px) {
    .client-week-picker__top {
        align-items: flex-start;
        flex-wrap: wrap;
    }
    .client-week-days {
        width: 100%;
        overflow: visible;
    }
    .client-week-day {
        width: 100%;
        min-width: 0;
    }
}

`;
