export const clientAccountLoadingAndMobileStyles = `
.client-session-loading {
    padding: 32px;
    border-radius: 22px;
    background: #fff;
    color: #80666e;
    text-align: center;
    box-shadow: 0 16px 42px rgba(83,48,58,.06);
}
@media (max-width: 760px) {
    .client-booking-gate__benefits {
        grid-template-columns: 1fr;
    }
    .client-booking-panel__welcome {
        flex-direction: column;
    }
    .client-booking-panel__account {
        width: 100%;
    }
    .client-booking-panel__identity {
        grid-template-columns: 1fr;
    }
    .client-navbar-actions {
        gap: 5px;
    }
    .client-auth-button,
    .client-account-button {
        padding: 8px 10px;
        font-size: .78rem;
    }
    .client-account__profile {
        grid-template-columns: 1fr;
    }
    .client-account__appointment {
        grid-template-columns: 1fr;
    }
    .client-profile-editor__actions {
        grid-template-columns: 1fr;
    }
}
`;
