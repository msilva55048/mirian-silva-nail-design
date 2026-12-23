export const adminEnhancementMessagesAndEditingStyles = `
.admin-message-center {
    display: grid;
    gap: 12px;
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid #e4cfd6;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.96);
    box-shadow: 0 10px 28px rgba(83, 48, 58, 0.06);
}
.admin-message-center__header {
    display: flex;
    justify-content: space-between;
    gap: 14px;
    align-items: center;
}
.admin-message-center__header h2 {
    margin: 0 0 5px;
    font-size: 1.05rem;
}
.admin-message-center__header p {
    margin: 0;
    color: #80666e;
    font-size: .86rem;
}
.admin-message-center__count {
    min-width: 64px;
    height: 46px;
    display: grid;
    place-items: center;
    border: 1px solid #d8bfc7;
    border-radius: 14px;
    padding: 0 14px;
    box-sizing: border-box;
    background: #fff7f9;
    color: #7a3f52;
    font-weight: 900;
    box-shadow: 0 6px 16px rgba(83, 48, 58, 0.06);
}
.admin-message-center__list {
    display: grid;
    gap: 9px;
}
.admin-message-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
    padding: 12px 13px;
    border-radius: 13px;
    background: #f8f1f3;
}
.admin-message-item strong,
.admin-message-item span {
    display: block;
}
.admin-message-item span {
    margin-top: 4px;
    color: #80666e;
    font-size: .8rem;
}
.admin-message-item a {
    border-radius: 10px;
    padding: 10px 12px;
    background: #1f9d59;
    color: #fff;
    font-size: .78rem;
    font-weight: 850;
    text-decoration: none;
    white-space: nowrap;
}
.admin-message-center__empty {
    margin: 0;
    color: #80666e;
    font-size: .88rem;
}

.admin-edit-form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 13px;
}
.admin-edit-form label {
    display: grid;
    gap: 7px;
    font-size: .84rem;
    font-weight: 800;
}
.admin-edit-form input,
.admin-edit-form select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-edit-form__full { grid-column: 1 / -1; }
.admin-edit-actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 5px;
}
.admin-edit-actions button {
    border: 0;
    border-radius: 10px;
    padding: 11px 14px;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}
.admin-edit-actions .save { background: #6d3445; }
.admin-edit-actions .cancel { background: #a23f4d; }
.admin-edit-actions .delete { background: #3e272d; }
.admin-edit-actions .close { background: #7d636b; }

`;
