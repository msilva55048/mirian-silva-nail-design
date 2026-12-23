export const adminModalsStyles = `
.admin-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    padding: 18px;
    background: rgba(35, 21, 26, 0.62);
    backdrop-filter: blur(4px);
}

.admin-modal {
    width: min(100%, 620px);
    max-height: calc(100vh - 36px);
    overflow: auto;
    border-radius: 22px;
    background: #fff;
    box-shadow: 0 28px 80px rgba(35, 21, 26, 0.3);
}

.admin-modal__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding: 22px 22px 16px;
    border-bottom: 1px solid #eee4e7;
}

.admin-modal__header h2 {
    margin: 0;
    font-size: 1.35rem;
}

.admin-modal__header p {
    margin: 6px 0 0;
    color: #80666e;
}

.admin-modal__close {
    width: 38px;
    height: 38px;
    flex: 0 0 auto;
    border: 0;
    border-radius: 50%;
    background: #ecd2da;
    color: #6d3445;
    font-size: 1.2rem;
    cursor: pointer;
}

.admin-modal__body {
    padding: 20px 22px 24px;
}

.admin-modal__actions {
    display: flex;
    align-items: stretch;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 22px;
}

.admin-modal__actions button {
    min-height: 46px;
    min-width: 148px;
    flex: 1 1 0;
    padding: 12px 18px;
    white-space: nowrap;
}

.admin-page .admin-modal__actions .admin-swap-cancel-button {
    background: var(--gradient-primary-action) !important;
    background-image: var(--gradient-primary-action) !important;
    border: 0 !important;
    border-radius: 12px !important;
    color: #fff !important;
    font: inherit;
    font-weight: 700;
}

.admin-page .admin-modal__actions .admin-swap-cancel-button:hover {
    background: var(--gradient-primary-action-hover) !important;
    background-image: var(--gradient-primary-action-hover) !important;
    border-color: transparent !important;
    color: #fff !important;
}

.admin-swap-card {
    border-color: var(--color-gold-border) !important;
    border-radius: 14px;
}

.admin-swap-active-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    border: 1px solid var(--color-gold-border);
    border-radius: 14px;
    padding: 14px 16px;
    background: #fffdf8;
}

.admin-swap-confirm-card {
    border: 1px solid var(--color-gold-border);
    border-radius: 14px;
    padding: 14px 16px;
    background: #fffdf8;
}

.admin-swap-confirm-card p { margin: 0; }

@media (max-width: 520px) {
    .admin-swap-active-card { align-items: flex-start; flex-direction: column; }
}

@media (max-width: 520px) {
    .admin-modal__actions {
        flex-direction: column-reverse;
        gap: 10px;
    }

    .admin-modal__actions button {
        width: 100%;
        min-width: 0;
    }
}

.admin-modal__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin-bottom: 22px;
}

.admin-modal__item {
    padding: 14px;
    border-radius: 14px;
    background: #faf6f7;
}

.admin-modal__item span {
    display: block;
    margin-bottom: 5px;
    color: #80666e;
    font-size: 0.78rem;
}

.admin-modal__item strong,
.admin-modal__item a {
    color: #312428;
    text-decoration: none;
    overflow-wrap: anywhere;
}

.admin-reschedule {
    padding-top: 20px;
    border-top: 1px solid #eee4e7;
}

.admin-reschedule h3 {
    margin: 0 0 6px;
}

.admin-reschedule > p {
    margin: 0 0 16px;
    color: #80666e;
    font-size: 0.9rem;
}

.admin-reschedule__fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}

.admin-reschedule__fields label {
    display: grid;
    gap: 7px;
    font-weight: 750;
    font-size: 0.88rem;
}

.admin-reschedule__fields input,
.admin-reschedule__fields select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 12px;
    background: #fff;
    color: #312428;
    font: inherit;
}

.admin-reschedule__message {
    margin: 13px 0 0;
    padding: 11px 12px;
    border-radius: 11px;
    background: #fff0f1;
    color: #a02f3d;
    font-size: 0.88rem;
}

.admin-reschedule__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 16px;
}

.admin-reschedule__save {
    border: 0;
    border-radius: 11px;
    padding: 11px 15px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-reschedule__save:disabled {
    opacity: 0.6;
    cursor: wait;
}

.admin-modal__whatsapp {
    display: inline-flex;
    margin-top: 16px;
    border-radius: 11px;
    padding: 11px 14px;
    background: #1f9d59;
    color: #fff;
    text-decoration: none;
    font-weight: 800;
}

@media (max-width: 560px) {
    .admin-modal__grid,
    .admin-reschedule__fields {
        grid-template-columns: 1fr;
    }

    .admin-modal__header,
    .admin-modal__body {
        padding-left: 17px;
        padding-right: 17px;
    }
}

`;
