export const adminClientsStyles = `
.admin-clients {
    padding: 22px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.94);
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.07);
}

.admin-clients__header {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    align-items: flex-start;
    margin-bottom: 20px;
}

.admin-clients__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #9a5368;
    font-size: 0.72rem;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
}

.admin-clients__header h2,
.admin-client-history h2,
.admin-client-editor h2 {
    margin: 0;
    color: #35272c;
}

.admin-clients__header p,
.admin-client-history > p {
    margin: 7px 0 0;
    color: #755961;
}

.admin-clients__count {
    min-width: 150px;
    padding: 13px 15px;
    border-radius: 16px;
    background: #f6e9ed;
    text-align: center;
}

.admin-clients__count strong,
.admin-clients__count span {
    display: block;
}

.admin-clients__count strong {
    color: #6d3445;
    font-size: 1.45rem;
}

.admin-clients__count span {
    margin-top: 3px;
    color: #755961;
    font-size: 0.75rem;
}

.admin-clients__search {
    margin-bottom: 20px;
}

.admin-appointments__search {
    margin-top: 18px;
}

.admin-clients__search label,
.admin-client-editor label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: 0.82rem;
    font-weight: 800;
}

.admin-clients__search input,
.admin-client-editor input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 11px 12px;
    background: #fff;
    color: #35272c;
    font: inherit;
}

.admin-clients__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 15px;
}

.admin-client-card {
    padding: 17px;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 18px;
    background: #fff;
    box-shadow: 0 8px 24px rgba(83, 48, 58, 0.05);
}

.admin-client-card__top {
    display: flex;
    gap: 12px;
    align-items: center;
}

.admin-client-card__avatar {
    width: 46px;
    height: 46px;
    flex: 0 0 46px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: linear-gradient(135deg, #6d3445, #aa667a);
    color: #fff;
    font-weight: 900;
}

.admin-client-card__top h3 {
    margin: 0 0 4px;
    color: #35272c;
}

.admin-client-card__top a,
.admin-client-card__top span {
    display: block;
    color: #755961;
    font-size: 0.79rem;
    text-decoration: none;
}

.admin-client-card__metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin: 16px 0 12px;
}

.admin-client-card__metrics div,
.admin-client-card__next {
    padding: 11px;
    border-radius: 12px;
    background: #faf5f7;
}

.admin-client-card__metrics span,
.admin-client-card__next span {
    display: block;
    color: #8a7078;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
}

.admin-client-card__metrics strong,
.admin-client-card__next strong {
    display: block;
    margin-top: 4px;
    color: #4d363e;
    font-size: 0.84rem;
}

.admin-client-card__next {
    margin-bottom: 12px;
    background: #f3e4e9;
    cursor: pointer;
}

.admin-client-card__actions {
    display: flex;
    gap: 8px;
}

.admin-client-card__actions button {
    flex: 1;
    border: 0;
    border-radius: 10px;
    padding: 10px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-size: 0.76rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-client-card__actions button.is-secondary {
    background: #eacdd6;
    color: #6d3445;
}

.admin-client-card__actions button.is-nail-record {
    background: #8d465b;
    color: #fff;
}

.admin-client-history,
.admin-client-editor {
    position: relative;
    width: min(100%, 650px);
    max-height: calc(100vh - 40px);
    overflow: auto;
    box-sizing: border-box;
    padding: 24px;
    border-radius: 22px;
    background: #fff;
    box-shadow: 0 22px 60px rgba(45, 25, 31, 0.22);
}

.admin-password-reset { position: relative; width: min(100%, 520px); max-height: calc(100vh - 32px); overflow: auto; box-sizing: border-box; padding: 24px; border-radius: 22px; background: #fff; box-shadow: 0 22px 64px rgba(53, 31, 39, .22); }
.admin-password-reset form { display: grid; gap: 13px; }
.admin-password-reset form > label:not(.admin-password-reset__authorization) { display: grid; gap: 6px; color: #5e424b; font-size: .84rem; font-weight: 800; }
.admin-password-reset input:not([type="checkbox"]) { width: 100%; box-sizing: border-box; border: 1px solid #dbc8ce; border-radius: 11px; padding: 11px 12px; font: inherit; }
.admin-password-reset__authorization { display: flex; gap: 9px; align-items: flex-start; color: #5e424b; font-size: .82rem; line-height: 1.4; }
.admin-password-reset__authorization input { margin-top: 2px; accent-color: #6d3445; }
.admin-password-reset__actions { display: flex; gap: 9px; }
.admin-password-reset__actions button, .admin-password-reset form > button { border: 0; border-radius: 10px; padding: 11px 14px; background: #6d3445; color: #fff; font: inherit; font-weight: 850; cursor: pointer; }
.admin-password-reset__actions button { flex: 1; }
.admin-password-reset__actions button.is-secondary, .admin-password-reset form > button.is-secondary { background: #eacdd6; color: #6d3445; }
.admin-password-reset__error { margin: 0; color: #a32642; font-size: .86rem; }
.admin-password-reset__toast { position: fixed; z-index: 1200; right: 18px; bottom: 18px; max-width: min(560px, calc(100vw - 36px)); padding: 15px 18px; border-radius: 14px; background: #315d47; color: #fff; box-shadow: 0 12px 32px rgba(0,0,0,.18); line-height: 1.45; }
.admin-password-reset__toast[role="alert"] { background: #8d3348; }
@media (max-width: 520px) { .admin-password-reset { padding: 18px; border-radius: 18px; } .admin-password-reset__actions { flex-direction: column; } }

.admin-client-editor {
    width: min(100%, 470px);
    display: grid;
    gap: 15px;
}

.admin-client-history__list {
    display: grid;
    gap: 9px;
    margin-top: 20px;
}

.admin-client-history__list article {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    padding: 13px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 13px;
    background: #faf6f7;
}

.admin-client-history__list article.is-cancelled-cleanable {
    cursor: pointer;
    border-color: rgba(162, 63, 77, .24);
    background: #fff7f8;
    transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease;
}

.admin-client-history__list article.is-confirmed-deletable {
    cursor: pointer;
    border-color: rgba(61, 117, 83, .22);
    background: #f8fcf9;
    transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease;
}

.admin-client-history__list article.is-confirmed-deletable:hover {
    transform: translateY(-1px);
    border-color: rgba(61, 117, 83, .4);
    box-shadow: 0 8px 20px rgba(83, 48, 58, .08);
}

.admin-client-history__list article.is-confirmed-deletable:focus-visible {
    outline: 3px solid rgba(61, 117, 83, .16);
    outline-offset: 2px;
}

.admin-client-history__list article.is-cancelled-cleanable:hover {
    transform: translateY(-1px);
    border-color: rgba(162, 63, 77, .42);
    box-shadow: 0 8px 20px rgba(83, 48, 58, .08);
}

.admin-client-history__list article.is-cancelled-cleanable:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .2);
    outline-offset: 2px;
}

.admin-client-history__cancelled-action {
    display: grid;
    gap: 3px;
    text-align: right;
}

.admin-client-history__cancelled-action strong {
    color: #a23f4d;
    font-size: .78rem;
}

.admin-client-history__cancelled-action small {
    color: #9a7079;
    font-size: .68rem;
}

.admin-client-history__confirmed-action {
    display: grid;
    gap: 3px;
    text-align: right;
}

.admin-client-history__confirmed-action strong {
    color: #2f7750;
    font-size: .78rem;
}

.admin-client-history__confirmed-action small {
    color: #72867a;
    font-size: .68rem;
}

.admin-client-history__list article.is-clearing {
    opacity: .55;
    pointer-events: none;
}

.admin-client-history__list strong,
.admin-client-history__list span {
    display: block;
}

.admin-client-history__list div > span {
    margin-top: 3px;
    color: #755961;
    font-size: 0.78rem;
}

@media (max-width: 800px) {
    .admin-clients__grid {
        grid-template-columns: 1fr;
    }

    .admin-clients__header {
        flex-direction: column;
    }

    .admin-clients__count {
        width: 100%;
        box-sizing: border-box;
    }

    .admin-client-card__actions {
        flex-direction: column;
    }
}

@media (max-width: 800px) {
    .admin-summary {
        grid-template-columns: 1fr;
    }

    .admin-toolbar {
        grid-template-columns: 1fr;
    }

    .admin-appointment__details {
        grid-template-columns: 1fr 1fr;
    }
}

`;
