export const adminEnhancementNailRecordsStyles = `
/* REGISTROS FOTOGRÁFICOS DAS UNHAS */

.admin-client-history {
    width: min(100%, 820px);
}

.admin-client-history__section {
    margin-top: 24px;
    padding-top: 22px;
    border-top: 1px solid #eee4e7;
}

.admin-client-history__section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
}

.admin-client-history__section-header h3 {
    margin: 0;
    color: #35272c;
    font-size: 1.05rem;
}

.admin-client-history__section-header p {
    margin: 5px 0 0;
    color: #80666e;
    font-size: 0.82rem;
    line-height: 1.5;
}

.admin-nail-record__new-button {
    flex: 0 0 auto;
    border: 0;
    border-radius: 11px;
    padding: 11px 14px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-form {
    display: grid;
    gap: 15px;
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid #e8d8dd;
    border-radius: 16px;
    background: #fcf8f9;
}

.admin-nail-form__camera-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.admin-nail-form__file-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 10px 14px;
    border: 1px solid #cfaab5;
    border-radius: 11px;
    background: #fff;
    color: #6d3445;
    font-size: 0.8rem;
    font-weight: 900;
    cursor: pointer;
    overflow: hidden;
}

.admin-nail-form__file-button.is-camera {
    background: var(--color-primary-action);
    border-color: transparent;
    color: #fff;
}

.admin-nail-form__file-button input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
}

.admin-nail-form textarea {
    width: 100%;
    min-height: 100px;
    resize: vertical;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}

.admin-nail-form textarea:focus {
    outline: 2px solid rgba(184, 120, 139, 0.26);
    border-color: #a96679;
}

.admin-nail-form__previews {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.admin-nail-form__preview {
    position: relative;
    overflow: hidden;
    border-radius: 13px;
    aspect-ratio: 1;
    background: #efe3e7;
}

.admin-nail-form__preview img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
}

.admin-nail-form__preview button {
    position: absolute;
    top: 7px;
    right: 7px;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 50%;
    background: rgba(45, 25, 31, 0.84);
    color: #fff;
    font-size: 1rem;
    cursor: pointer;
}

.admin-nail-form__hint,
.admin-nail-form__message {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.5;
}

.admin-nail-form__hint {
    color: #80666e;
}

.admin-nail-form__message.is-error {
    color: #a02f3d;
}

.admin-nail-form__message.is-success {
    color: #287c4a;
}

.admin-nail-form__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.admin-nail-form__actions button {
    border: 0;
    border-radius: 11px;
    padding: 12px 15px;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-form__actions .save {
    background: #6d3445;
    color: #fff;
}

.admin-nail-form__actions .cancel {
    background: #eacdd6;
    color: #6d3445;
}

.admin-nail-form__actions button:disabled {
    opacity: 0.55;
    cursor: wait;
}

.admin-nail-records {
    display: grid;
    gap: 13px;
}

.admin-nail-record {
    padding: 15px;
    border: 1px solid #eadde1;
    border-radius: 15px;
    background: #fff;
}

.admin-nail-record__top {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: flex-start;
}

.admin-nail-record__top strong {
    color: #4d363e;
}

.admin-nail-record__top span {
    color: #8a7078;
    font-size: 0.76rem;
    white-space: nowrap;
}

.admin-nail-record__top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.admin-nail-record__delete {
    border: 1px solid #dfa5ae;
    border-radius: 9px;
    padding: 7px 10px;
    background: #f7dde1;
    color: #a23f4d;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-record__delete:hover {
    background: #f5d3d8;
}

.admin-nail-record__delete:disabled {
    opacity: 0.55;
    cursor: wait;
}

.admin-nail-record__notes {
    margin: 10px 0 0;
    color: #654d55;
    font-size: 0.86rem;
    line-height: 1.55;
    white-space: pre-wrap;
}

.admin-nail-record__photos {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
    margin-top: 13px;
}

.admin-nail-record__photos a {
    overflow: hidden;
    border-radius: 12px;
    aspect-ratio: 1;
    background: #efe3e7;
}

.admin-nail-record__photos img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
}

.admin-nail-records__empty,
.admin-nail-records__loading {
    padding: 18px;
    border-radius: 13px;
    background: #faf5f7;
    color: #80666e;
    text-align: center;
    font-size: 0.84rem;
}

@media (max-width: 620px) {
    .admin-client-history {
        width: min(100%, 650px);
        padding: 19px;
    }

    .admin-client-history__section-header {
        flex-direction: column;
    }

    .admin-nail-record__new-button {
        width: 100%;
    }

    .admin-nail-form__camera-actions,
    .admin-nail-form__actions {
        flex-direction: column;
    }

    .admin-nail-form__file-button,
    .admin-nail-form__actions button {
        width: 100%;
        box-sizing: border-box;
    }

    .admin-nail-form__previews,
    .admin-nail-record__photos {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .admin-nail-record__top {
        flex-direction: column;
    }
}

`;
