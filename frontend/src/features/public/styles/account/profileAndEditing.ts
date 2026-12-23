export const clientAccountProfileAndEditingStyles = `
.client-profile-editor {
    width: min(540px, calc(100% - 28px));
}
.client-profile-editor__form {
    display: grid;
    gap: 14px;
}
.client-profile-editor__form label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: .85rem;
    font-weight: 800;
}
.client-profile-editor__form input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-profile-editor__form input:focus {
    outline: none;
    border-color: #a86175;
    box-shadow: 0 0 0 3px rgba(168, 97, 117, .1);
}
.client-profile-editor__hint {
    color: #9a7d86;
    font-weight: 500;
    font-size: .72rem;
}
.client-profile-editor__actions {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 9px;
    margin-top: 4px;
}
.client-profile-editor__save,
.client-profile-editor__cancel {
    border: 0;
    border-radius: 13px;
    padding: 13px 15px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-profile-editor__save {
    background: linear-gradient(135deg, #8d4960, #6e3447);
    color: #fff;
}
.client-profile-editor__cancel {
    background: #eacdd6;
    color: #6d4853;
}
.client-profile-editor__save:disabled,
.client-profile-editor__cancel:disabled {
    opacity: .6;
    cursor: wait;
}
.client-account__section {
    margin-top: 22px;
}
.client-account__section h3 {
    margin: 0 0 12px;
    color: #4a343b;
}
.client-account__appointments {
    display: grid;
    gap: 10px;
}
.client-account__appointment {
    display: grid;
    grid-template-columns: minmax(0,1fr) auto;
    gap: 14px;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    padding: 14px;
    border: 1px solid #eadde1;
    border-radius: 14px;
    background: #fff;
    color: inherit;
    text-align: left;
    font: inherit;
}
.client-account__appointment.is-editable {
    cursor: pointer;
    transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease;
}
.client-account__appointment.is-editable:hover {
    transform: translateY(-1px);
    border-color: #c995a5;
    box-shadow: 0 8px 22px rgba(83,48,58,.08);
}
.client-account__appointment-hint {
    margin-top: 7px !important;
    color: #9a5368 !important;
    font-weight: 800;
}
.client-account__appointment strong,
.client-account__appointment span {
    display: block;
}
.client-account__appointment span {
    margin-top: 4px;
    color: #80666e;
    font-size: .82rem;
}
.client-account__status {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    border-radius: 999px;
    padding: 7px 10px;
    background: #f3e7ea;
    color: #6d3445;
    font-size: .72rem;
    font-weight: 900;
    white-space: nowrap;
}
.client-edit-actions {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    margin-top: 16px;
}
.client-edit-cancel {
    width: 100%;
    border: 1px solid #d8a6b3;
    border-radius: 13px;
    padding: 13px 16px;
    background: #f7dde1;
    color: #a23f4d;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-edit-cancel:disabled {
    opacity: .6;
    cursor: wait;
}
.client-edit-current {
    margin: 14px 0 4px;
    padding: 13px 14px;
    border-radius: 13px;
    background: #faf5f7;
    color: #6d4a55;
}
.client-edit-current strong,
.client-edit-current span {
    display: block;
}
.client-edit-current span {
    margin-bottom: 4px;
    font-size: .72rem;
    font-weight: 850;
    text-transform: uppercase;
    color: #9a6c79;
}

.client-account__empty {
    padding: 18px;
    border-radius: 14px;
    background: #faf5f7;
    color: #80666e;
    text-align: center;
}
`;
