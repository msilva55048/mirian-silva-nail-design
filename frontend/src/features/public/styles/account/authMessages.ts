export const clientAccountAuthMessagesStyles = `
.client-password-toggle {
    position: absolute;
    top: 50%;
    right: 10px;
    transform: translateY(-50%);
    border: 0;
    border-radius: 9px;
    padding: 7px 9px;
    background: #ecd4da;
    color: #6d3445;
    font: inherit;
    font-size: .76rem;
    font-weight: 900;
    cursor: pointer;
}
.client-auth-submit,
.client-account__primary,
.client-account__logout {
    border: 0;
    border-radius: 12px;
    padding: 13px 16px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-auth-submit,
.client-account__primary {
    background: var(--color-primary-action);
    color: #fff;
}
.client-auth-submit:disabled {
    opacity: .6;
    cursor: wait;
}
.client-auth-message {
    margin: 0;
    border-radius: 12px;
    padding: 11px 12px;
    font-size: .86rem;
}
.client-auth-message.is-error {
    background: #fff0f1;
    color: #a02f3d;
}
.client-auth-message.is-success {
    background: #edf8f1;
    color: #287044;
}

.client-forgot-password {
    justify-self: end;
    margin-top: -4px;
    border: 0;
    padding: 2px 0;
    background: transparent;
    color: #8b485d;
    font: inherit;
    font-size: .82rem;
    font-weight: 850;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
}

.client-recovery-actions {
    display: grid;
    gap: 9px;
}

.client-recovery-secondary {
    border: 1px solid #d1b5be;
    border-radius: 12px;
    padding: 12px 15px;
    background: #fcf0f2;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}

.client-recovery-secondary:disabled {
    opacity: .55;
    cursor: wait;
}

.client-recovery-success-actions {
    display: grid;
    gap: 9px;
    margin-top: 4px;
}
`;
