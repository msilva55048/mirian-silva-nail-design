export const clientAccountBookingGateStyles = `
.client-booking-gate {
    position: relative;
    overflow: hidden;
    padding: clamp(28px, 5vw, 46px);
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 26px;
    background:
        radial-gradient(circle at top right, rgba(188, 112, 136, .18), transparent 20rem),
        linear-gradient(145deg, #fff, #fbf4f6);
    box-shadow: 0 20px 55px rgba(83, 48, 58, .09);
}
.client-booking-gate__badge {
    display: inline-flex;
    margin-bottom: 14px;
    border-radius: 999px;
    padding: 7px 11px;
    background: #f2e0e6;
    color: #8a465b;
    font-size: .72rem;
    font-weight: 900;
    letter-spacing: .09em;
    text-transform: uppercase;
}
.client-booking-gate h3 {
    max-width: 660px;
    margin: 0;
    color: #35272c;
    font-size: clamp(1.75rem, 4vw, 2.65rem);
    line-height: 1.08;
}
.client-booking-gate > p {
    max-width: 650px;
    margin: 15px 0 0;
    color: #755961;
    font-size: 1rem;
    line-height: 1.65;
}
.client-booking-gate__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 11px;
    margin-top: 24px;
}
.client-booking-gate__primary,
.client-booking-gate__secondary {
    border-radius: 13px;
    padding: 13px 18px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-booking-gate__primary {
    border: 0;
    background: var(--color-primary-action);
    color: #fff;
    box-shadow: 0 10px 24px rgba(109, 52, 69, .2);
}
.client-booking-gate__secondary {
    border: 1px solid #d7c0c7;
    background: #fff;
    color: #6d3445;
}
.client-booking-gate__benefits {
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    gap: 10px;
    margin-top: 28px;
}
.client-booking-gate__benefits div {
    padding: 14px;
    border-radius: 14px;
    background: rgba(255,255,255,.8);
    border: 1px solid rgba(125, 78, 91, .09);
}
.client-booking-gate__benefits strong,
.client-booking-gate__benefits span {
    display: block;
}
.client-booking-gate__benefits strong {
    color: #5a3e47;
    font-size: .86rem;
}
.client-booking-gate__benefits span {
    margin-top: 4px;
    color: #8a7078;
    font-size: .75rem;
    line-height: 1.4;
}
.client-booking-panel {
    padding: clamp(22px, 4vw, 34px);
    border: 1px solid rgba(125, 78, 91, .13);
    border-radius: 24px;
    background: #fff;
    box-shadow: 0 18px 50px rgba(83,48,58,.08);
}
.client-booking-panel__welcome {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 18px;
    margin-bottom: 22px;
}
.client-booking-panel__welcome h3 {
    margin: 4px 0 0;
    color: #35272c;
    font-size: clamp(1.5rem, 3vw, 2rem);
}
.client-booking-panel__welcome p {
    margin: 8px 0 0;
    color: #80666e;
}
.client-booking-panel__account {
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 10px 13px;
    background: #faf5f7;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
    white-space: nowrap;
}
.client-booking-panel__identity {
    display: grid;
    grid-template-columns: repeat(2, minmax(0,1fr));
    gap: 10px;
    margin-bottom: 20px;
}
.client-booking-panel__identity div {
    padding: 12px 13px;
    border-radius: 13px;
    background: #faf5f7;
}
.client-booking-panel__identity span,
.client-booking-panel__identity strong {
    display: block;
}
.client-booking-panel__identity span {
    margin-bottom: 4px;
    color: #8a7078;
    font-size: .7rem;
    font-weight: 850;
    text-transform: uppercase;
}
.client-booking-panel__identity strong {
    color: #4d363e;
    font-size: .87rem;
    overflow-wrap: anywhere;
}
.client-booking-panel__service {
    display: grid;
    gap: 8px;
}
.client-booking-panel__service label {
    color: #5f454d;
    font-size: .86rem;
    font-weight: 900;
}
.client-booking-panel__service select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 13px;
    padding: 13px 14px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-booking-panel__continue {
    width: 100%;
    margin-top: 17px;
    border: 0;
    border-radius: 13px;
    padding: 14px 18px;
    background: var(--color-primary-action);
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-booking-panel__continue:disabled {
    opacity: .55;
    cursor: not-allowed;
}
`;
