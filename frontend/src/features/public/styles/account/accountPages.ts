export const clientAccountAccountPagesStyles = `
.client-account__profile {
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    gap: 10px;
    margin: 20px 0;
}
.admin-booking-card__client-heading{display:flex;align-items:center;gap:8px}
.client-account__profile div {
    padding: 13px;
    border-radius: 14px;
    background: #faf5f7;
}
.client-account__profile span,
.client-account__profile strong {
    display: block;
}
.client-account__profile span {
    margin-bottom: 5px;
    color: #8a7078;
    font-size: .72rem;
    font-weight: 850;
    text-transform: uppercase;
}
.client-account__profile strong {
    overflow-wrap: anywhere;
    color: #4d363e;
    font-size: .9rem;
}
.client-account__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 24px;
}
.client-account__logout {
    background: var(--color-primary-action);
    color: #fff;
}
.client-account__referral-button {
    flex: 1 1 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    width: 100%;
    border: 1px solid var(--color-primary-action);
    border-radius: 13px;
    padding: 13px 15px;
    background: var(--color-primary-action);
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
    box-shadow: 0 7px 18px rgba(83, 48, 58, .05);
}
.client-account__referral-button:hover {
    border-color: #b9798e;
    background: linear-gradient(135deg, #f9e4e8, #eccbd6);
}
.client-account__referral-button:disabled {
    opacity: .6;
    cursor: wait;
}
.client-waitlist-submit-button,
.client-waitlist-submit-button:hover,
.client-waitlist-submit-button:focus-visible,
.client-waitlist-submit-button:disabled {
    background: var(--color-primary-action);
    background-color: var(--color-primary-action);
    color: #fff;
    opacity: 1;
    filter: none;
}
.client-waitlist-submit-button:disabled {
    cursor: not-allowed;
}
.client-account__referral-summary {
    display: grid;
    gap: 9px;
    margin: 18px 0 22px;
    border: 1px solid #ead9de;
    border-radius: 16px;
    padding: 15px;
    background: linear-gradient(145deg, #fffafb, #fbf1f4);
}
.client-account__referral-summary strong {
    color: #633b49;
    font-size: .94rem;
}
.client-account__referral-summary p {
    margin: 0;
    color: #80666e;
    font-size: .82rem;
    line-height: 1.45;
}
.client-account__referral-summary.is-ready {
    border-color: #d6b0bd;
    background: linear-gradient(145deg, #fff7fa, #f8e6ec);
}
.client-account__referral-summary.is-reserved {
    border-color: #d9c5a5;
    background: linear-gradient(145deg, #fffaf0, #f8efe0);
}
.client-referral-invite {
    border-radius: 12px;
    padding: 11px 12px;
    background: #f8e7ec;
    color: #fff;
    font-size: .84rem;
    line-height: 1.45;
}
.client-account__appointment-discount {
    margin-top: 7px !important;
    color: #287044 !important;
    font-weight: 850;
}
.booking-modal__discount {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
}
.booking-modal__discount span {
    color: #287044;
    font-weight: 850;
}
.booking-modal__discount strong {
    color: #287044;
}
.booking-modal__discount s {
    margin-right: 7px;
    color: #9a7d86;
    font-weight: 500;
}
.client-account__edit-profile {
    flex: 1 1 100%;
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr) 28px;
    align-items: center;
    gap: 11px;
    width: 100%;
    border: 1px solid #eacdd5;
    border-radius: 16px;
    padding: 12px 14px;
    background: var(--color-primary-action);
    color: #fff;
    text-align: left;
    font: inherit;
    cursor: pointer;
    box-shadow: 0 7px 18px rgba(83, 48, 58, .05);
}
.client-account__edit-profile-icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 13px;
    background: rgba(255,255,255,.18);
    color: #fff;
    font-size: 1.1rem;
    font-weight: 900;
}
.client-account__edit-profile > span:nth-child(2) {
    min-width: 0;
    display: grid;
    gap: 2px;
}
.client-account__edit-profile strong {
    color: #fff;
    font-size: .91rem;
}
.client-account__edit-profile small {
    color: rgba(255,255,255,.82);
    font-size: .71rem;
}
.client-account__edit-profile-arrow {
    color: #fff;
    font-size: 1.35rem;
    font-weight: 900;
}
`;
