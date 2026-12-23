export const adminEnhancementBookingCardsStyles = `
.admin-booking-card {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #e0c7cf;
    border-left: 6px solid #8b485d;
    border-radius: 17px;
    padding: 17px 18px;
    background: linear-gradient(135deg, #fff, #fbf4f6);
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.07);
    text-align: left;
    cursor: pointer;
}
.admin-booking-card:hover {
    transform: translateY(-1px);
    box-shadow: 0 13px 32px rgba(83, 48, 58, 0.1);
}
.admin-booking-card.is-cancelled {
    opacity: .68;
    border-left-color: #aaa0a4;
}
.admin-booking-card__top {
    display: grid;
    gap: 14px;
}
.admin-booking-card__top .admin-status {
    width: 100%;
}
.admin-booking-card__time {
    color: #8b485d;
    font-size: 1.08rem;
    font-weight: 900;
}
.admin-booking-card h3 {
    margin: 5px 0 0;
    color: #302126;
}
.admin-booking-card__details {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin-top: 14px;
}
.admin-booking-card__details div {
    padding: 10px 11px;
    border-radius: 11px;
    background: #f7ecef;
}
.admin-booking-card__details span,
.admin-booking-card__details strong {
    display: block;
}
.admin-booking-card__details span {
    color: #80666e;
    font-size: .7rem;
    font-weight: 800;
    text-transform: uppercase;
}
.admin-booking-card__details strong {
    margin-top: 4px;
    color: #4d363e;
    font-size: .84rem;
    overflow-wrap: anywhere;
}
.admin-booking-card__footer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 13px;
}
.admin-booking-card__footer a,
.admin-booking-card__footer button {
    border: 0;
    border-radius: 9px;
    padding: 9px 11px;
    color: #fff;
    font: inherit;
    font-size: .78rem;
    font-weight: 800;
    text-decoration: none;
    cursor: pointer;
}
.admin-booking-card__footer button { background: #6d3445; }
.admin-booking-card__footer a { background: #1f9d59; }

.admin-booking-card__footer a.is-due {
    background: #c56b2f;
}
.admin-booking-card__footer a.is-opened {
    background: #7f777a;
}

.admin-month-agenda {
    display: grid;
    gap: 18px;
    margin-top: 18px;
    padding: 22px;
    border: 1px solid rgba(154, 97, 115, .16);
    border-radius: 24px;
    background: rgba(255,255,255,.96);
    box-shadow: 0 16px 40px rgba(92,56,67,.07);
}
.admin-month-agenda__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
}
.admin-month-agenda__header > div:first-child {
    display: grid;
    gap: 4px;
}
.admin-month-agenda__header span {
    color: #9a5d70;
    font-size: .74rem;
    font-weight: 900;
    letter-spacing: .08em;
    text-transform: uppercase;
}
.admin-month-agenda__header strong {
    color: #402f35;
    font-size: 1.22rem;
    text-transform: capitalize;
}
.admin-month-agenda__nav {
    display: flex;
    align-items: center;
    gap: 8px;
}
.admin-month-agenda__nav button {
    min-width: 42px;
    height: 42px;
    border: 1px solid #d1b5be;
    border-radius: 12px;
    background: #fcf0f2;
    color: #6d3445;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.admin-month-agenda__today {
    padding: 0 13px;
    width: auto !important;
}
.admin-month-agenda__days {
    display: grid;
    gap: 16px;
}
.admin-month-agenda__day {
    display: grid;
    gap: 9px;
}
.admin-month-agenda__day-header {
    display: flex;
    align-items: center;
    gap: 10px;
}
.admin-month-agenda__day-header strong {
    color: #5b3c47;
    font-size: .95rem;
}
.admin-month-agenda__day-header::after {
    content: "";
    flex: 1;
    height: 1px;
    background: #eadde1;
}
@media (max-width: 650px) {
    .admin-month-agenda {
        padding: 16px;
    }
    .admin-month-agenda__header {
        align-items: flex-start;
        flex-direction: column;
    }
    .admin-month-agenda__nav {
        width: 100%;
        justify-content: flex-end;
    }
}

`;
