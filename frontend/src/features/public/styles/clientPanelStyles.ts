export const clientPanelStyles = `
                .client-logged-page {
                    min-height: 100vh;
                    background: #fff8fa;
                    padding: 24px 0 64px;
                }
                .client-logged-page--account-section {
                    min-height: 0 !important;
                    padding-bottom: 0 !important;
                }
                .client-logged-header {
                    width: min(1160px, calc(100% - 32px));
                    margin: 0 auto 22px;
                    display: flex;
                    flex-direction: column;
                    align-items: stretch;
                    gap: 16px;
                    padding: 14px 16px;
                    border: 1px solid rgba(125, 78, 91, .12);
                    border-radius: 18px;
                    background: #fff;
                    box-shadow: 0 10px 28px rgba(83, 48, 58, .06);
                }
                .client-logged-header__brand {
                    display: flex;
                    align-items: center;
                    gap: 11px;
                    min-width: 0;
                    flex: 1 1 auto;
                }
                .client-logged-header__brand img {
                    width: 44px;
                    height: 44px;
                    border-radius: 50%;
                    object-fit: cover;
                }
                .client-logged-header__brand strong,
                .client-logged-header__brand span {
                    display: block;
                }
                .client-logged-header__brand strong {
                    color: #4d363e;
                    font-size: .98rem;
                }
                .client-logged-header__brand span {
                    margin-top: 2px;
                    color: #8a7078;
                    font-size: .76rem;
                }
                .client-logged-header__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
                .client-logged-header__brand > div { min-width: 0; }
                .client-logged-header__brand strong,
                .client-logged-header__brand span { overflow: visible; white-space: normal; }
                .client-logged-header__actions {
                    display: flex;
                    width: auto;
                    flex: 0 0 auto;
                    margin-left: auto;
                    align-items: center;
                }
                .client-logged-header__actions button {
                    border: 0;
                    border-radius: 14px;
                    padding: 16px 18px;
                    font: inherit;
                    font-size: 1.02rem;
                    font-weight: 850;
                    cursor: pointer;
                }
                .client-logged-header__appointments {
                    background: #6d3445;
                    color: #fff;
                    width: min(440px, 100%);
                    margin-top: 14px;
                }
                .client-account-nav {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 10px;
                    margin-top: 14px;
                }
                .client-account-nav button {
                    min-height: 54px;
                    border: 1px solid #eacdd7;
                    border-radius: 14px;
                    background: #f8e3e9;
                    color: #6d3445;
                    font: inherit;
                    font-weight: 800;
                    cursor: pointer;
                }
                .client-account-nav button:hover,
                .client-account-nav button.is-active { background: #6d3445; color: #fff; }
                .client-account__section-title { margin: 22px 0 12px; color: #5f3c47; }
                .client-account__appointment { cursor: default; }
                .client-account__appointment.is-editable { cursor: pointer; }
                .client-account__appointment.is-history { opacity: .92; }
                .client-account__status.status-confirmed { background: #e7f7eb; color: #397348; }
                .client-account__status.status-pending { background: #fff5d9; color: #8a6500; }
                .client-account__status.status-completed { background: #e8f0ff; color: #315c9b; }
                .client-account__status.status-cancelled { background: #fff0f0; color: #a85454; }
                .client-account__status.status-no-show { background: #f2edf4; color: #725d78; }
                .client-waitlist-field { display: grid; gap: 6px; margin: 12px 0; color: #6d3445; font-weight: 700; }
                .client-waitlist-field select { border: 1px solid #ead9df; border-radius: 10px; padding: 10px; font: inherit; }
                .client-waitlist-services { margin: 14px 0 18px; }
                .client-waitlist-services .service-card { padding: 22px 20px; }
                .client-waitlist-services .service-card.is-selected { border-color: #9a5368; box-shadow: 0 0 0 2px rgba(154,83,104,.12); }
                .client-waitlist-services .service-card__button[aria-pressed="true"] { background: var(--color-primary-action); color: #fff; }
                .client-waitlist-calendar { margin: 12px 0; }
                .client-waitlist-request { display: grid; gap: 4px; border: 1px solid #ead9df; border-radius: 12px; padding: 12px; margin-top: 8px; color: #6d5961; }
                .client-waitlist-request strong { color: #5f3c47; }
                .client-waitlist-request button { justify-self: start; border: 0; background: transparent; color: #a85454; font-weight: 700; cursor: pointer; padding: 4px 0; }
                .client-logged-header__actions {
                    gap: 9px;
                }
                .client-push-bell {
                    position: relative;
                    flex: 0 0 auto !important;
                    width: 48px !important;
                    padding: 10px !important;
                    border: 1px solid #eacdd7 !important;
                    background: #fcf0f2 !important;
                    color: #6d3445;
                    font-size: 1.3rem !important;
                }
                .client-push-bell.is-enabled { background: #f0faf2 !important; border-color: #9bcaa3 !important; color: #397348; }
                .client-push-bell.is-loading { background: #f3e2e8 !important; border-color: #eacdd7 !important; color: #a58d96; cursor: wait; opacity: .8; }
                .client-push-hint { margin: 6px 0 0; color: #8a7078; font-size: .75rem; text-align: right; }
                .client-notification-badge { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; background: #b94b70; color: #fff; font-size: .68rem; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
                .client-notifications-modal { max-height: min(78vh, 680px); overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y; }
                .client-notifications-modal__header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
                .client-notifications-modal__header button { border: 0; background: transparent; color: #a54870; font: inherit; font-size: .78rem; cursor: pointer; }
                .client-notifications-list { display: grid; gap: 8px; margin-top: 14px; }
                .client-notification-push-control { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid #cdb57a; border-radius: 12px; padding: 12px 14px; margin-top: 14px; background: #fffdf9; }
                .client-notification-push-control__copy { display: grid; gap: 3px; }
                .client-notification-push-control__copy strong { font-size: .9rem; }
                .client-notification-push-control__copy span { color: #806c74; font-size: .76rem; }
                .client-notification-push-toggle { position: relative; flex: 0 0 auto; width: 54px; height: 30px; border: 0; border-radius: 999px; padding: 0; background: #bd5364; cursor: pointer; transition: background .2s ease; }
                .client-notification-push-toggle.is-active { background: #4d9b68; }
                .client-notification-push-toggle:disabled { cursor: wait; opacity: .65; }
                .client-notification-push-toggle::after { content: ""; position: absolute; top: 4px; left: 4px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: transform .2s ease; }
                .client-notification-push-toggle.is-active::after { transform: translateX(24px); }
                .client-notification-item { display: grid; gap: 4px; width: 100%; text-align: left; border: 1px solid #eacdd7; border-radius: 12px; padding: 12px; background: #fcf0f2; color: #382d31; font: inherit; cursor: pointer; }
                .client-notification-item.is-unread { background: #f8e3e9; border-color: #cdb57a; }
                .client-notification-item strong { font-size: .92rem; }
                .client-notification-item p, .client-notification-item small { margin: 0; color: #806c74; }
                .client-notification-item small { font-size: .72rem; }
                .client-push-settings { display: grid; gap: 5px; border-top: 1px solid #ead9df; padding-top: 12px; }
                .client-push-settings button { justify-self: start; border: 0; border-radius: 999px; padding: 7px 12px; background: #ca3d84; color: #fff; font: inherit; cursor: pointer; }
                .client-logged-page .services {
                    padding-top: 4px;
                }
                .client-next-appointment {
                    width: min(1160px, calc(100% - 32px));
                    margin: 0 auto 18px;
                    padding: 13px 16px;
                    border: 1px solid #cdb57a;
                    border-radius: 14px;
                    background: #fffdf8;
                    color: #5f3c47;
                    text-align: center;
                    box-sizing: border-box;
                }
                .client-next-appointment p { margin: 0 0 8px; font-size: .86rem; line-height: 1.45; }
                .client-next-appointment > strong { display: block; font-size: .95rem; }
                .client-next-appointment__status { display: block; margin: 9px auto 0; padding: 6px 10px; border-radius: 999px; font-size: .78rem; font-weight: 800; }
                .client-next-appointment__status.is-scheduled { background: #fff5d9; color: #8a6500; }
                .client-next-appointment__status.is-confirmed { background: #e7f7eb; color: #397348; }
                .client-logged-page .services__grid {
                    gap: 18px;
                }
                .client-logged-page .service-card {
                    padding: 28px 24px;
                    min-height: unset;
                }
                .client-logged-page .service-card__button {
                    width: 100%;
                    box-sizing: border-box;
                    cursor: pointer;
                    font: inherit;
                }
                @media (max-width: 700px) {
                    .client-logged-header {
                        align-items: stretch;
                    }
                    .client-logged-header__actions {
                        width: auto;
                    }
                }
            `;
