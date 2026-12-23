export const clientAccountHeaderAndLoginStyles = `
.client-navbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}
.client-auth-button,
.client-account-button {
    border: 1px solid rgba(255,255,255,.55);
    border-radius: 999px;
    padding: 10px 15px;
    background: rgba(255,255,255,.12);
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
    backdrop-filter: blur(8px);
}
.client-account-button {
    background: #fff;
    color: #6d3445;
}
.client-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    padding: 18px;
    background: rgba(31,19,23,.58);
    backdrop-filter: blur(7px);
}
.client-modal {
    position: relative;
    width: min(100%, 520px);
    max-height: calc(100vh - 36px);
    overflow: auto;
    box-sizing: border-box;
    border-radius: 24px;
    padding: 28px;
    background: #fff;
    color: #35272c;
    box-shadow: 0 24px 80px rgba(33,17,22,.28);
}
.client-modal--account {
    width: min(100%, 760px);
}
.client-modal__close {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 38px;
    height: 38px;
    border: 0;
    border-radius: 50%;
    background: #ecd2d9;
    color: #6d3445;
    font-size: 1.35rem;
    cursor: pointer;
}
.client-modal__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #a05b70;
    font-size: .75rem;
    font-weight: 900;
    letter-spacing: .12em;
    text-transform: uppercase;
}
.client-modal h2 {
    margin: 0;
    color: #392a2f;
}
.client-modal > p {
    margin: 8px 0 22px;
    color: #80666e;
    line-height: 1.5;
}
.client-auth-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    margin-bottom: 20px;
    padding: 5px;
    border-radius: 14px;
    background: #f3e7ea;
}
.client-auth-tabs button {
    border: 0;
    border-radius: 10px;
    padding: 11px;
    background: transparent;
    color: #755961;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.client-auth-tabs button.is-active {
    background: #fff;
    color: #6d3445;
    box-shadow: 0 5px 16px rgba(83,48,58,.1);
}
.client-auth-form {
    display: grid;
    gap: 14px;
}
.client-auth-form label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: .85rem;
    font-weight: 800;
}
.client-auth-form input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-password-field {
    position: relative;
}
.client-password-field input {
    padding-right: 88px;
}

`;
