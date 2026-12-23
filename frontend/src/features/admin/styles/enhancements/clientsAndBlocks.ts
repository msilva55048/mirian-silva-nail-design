export const adminEnhancementClientsAndBlocksStyles = `
.admin-client-card__actions .is-danger {
    background: #a23f4d;
    color: #fff;
}
.admin-client-card__metrics {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.admin-block-manager--bottom {
    margin-top: 22px;
    margin-bottom: 0;
}
.admin-block-date-row {
    display: grid;
    grid-template-columns: minmax(180px, 260px) minmax(220px, 1fr);
    gap: 13px;
    align-items: end;
}
.admin-block-date-row label {
    display: grid;
    gap: 7px;
    font-weight: 800;
    font-size: .84rem;
}
.admin-block-date-row input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-block-times {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(86px, 1fr));
    gap: 9px;
    margin-top: 15px;
}
.admin-block-time {
    border: 1px solid #cfb1ba;
    border-radius: 11px;
    padding: 11px 8px;
    background: #fcf0f2;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.admin-block-time.is-selected {
    background: #6d3445;
    color: #fff;
    border-color: #6d3445;
}
.admin-block-submit-row {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) auto;
    gap: 10px;
    margin-top: 14px;
}
.admin-block-submit-row input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-block-submit-row button {
    border: 0;
    border-radius: 11px;
    padding: 11px 16px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.admin-block-submit-row button:disabled { opacity: .55; cursor: wait; }

.admin-top-agenda {
    display: grid;
    gap: 13px;
    margin-bottom: 18px;
}
.admin-top-agenda__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 16px 18px;
    border: 1px solid rgba(154, 83, 104, 0.2);
    border-radius: 18px;
    background: #fff;
}
.admin-top-agenda__header span,
.admin-top-agenda__header strong { display: block; }
.admin-top-agenda__header span {
    margin-bottom: 5px;
    color: #8a7078;
    font-size: .78rem;
    font-weight: 800;
    text-transform: uppercase;
}
.admin-top-agenda__header strong {
    color: #4d3039;
    text-transform: capitalize;
}
.admin-top-agenda .admin-booking-card {
    border: 1px solid #e0c7cf;
    border-left: 6px solid #8b485d;
    background: #fffafb;
    color: #35272c;
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.07);
}
.admin-top-agenda .admin-booking-card:hover {
    box-shadow: 0 13px 32px rgba(83, 48, 58, 0.10);
}
.admin-top-agenda .admin-booking-card h3 {
    color: #302126;
}
.admin-top-agenda .admin-booking-card__time {
    color: #8b485d;
}
.admin-top-agenda .admin-booking-card__details strong {
    color: #50373f;
}
.admin-top-agenda .admin-booking-card__details div {
    background: #f8eef1;
}
.admin-top-agenda .admin-booking-card__details span {
    color: #80666e;
}
.admin-top-agenda .admin-booking-card.is-cancelled {
    border-left-color: #aaa0a4;
    background: #f7f4f5;
}
.admin-empty--top {
    border: 1px dashed #d9bec7;
    background: rgba(255,255,255,.9);
}

@media (max-width: 850px) {
    .admin-dashboard-cards { grid-template-columns: 1fr 1fr; }
    .admin-booking-card__details { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 620px) {
    .admin-dashboard-cards,
    .admin-booking-card__details,
    .admin-edit-form,
    .admin-block-date-row,
    .admin-block-submit-row {
        grid-template-columns: 1fr;
    }
    .admin-edit-form__full,
    .admin-edit-actions { grid-column: auto; }
    .admin-section-heading,
    .admin-top-agenda__header,
    .admin-booking-card__top { flex-direction: column; align-items: stretch; }

    .admin-message-center__header {
        align-items: stretch;
        flex-direction: column;
    }

    .admin-message-item {
        grid-template-columns: 1fr;
        align-items: stretch;
    }
}

`;
