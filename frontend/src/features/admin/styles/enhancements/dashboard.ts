export const adminEnhancementDashboardStyles = `
.admin-dashboard-cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 18px;
}
.admin-dashboard-card {
    border: 1px solid #eacdd6;
    border-radius: 17px;
    padding: 18px;
    background: #fff;
    color: #6d3445;
    text-align: left;
    cursor: pointer;
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.06);
}
.admin-dashboard-card strong,
.admin-dashboard-card span {
    display: block;
}
.admin-dashboard-card strong {
    font-size: 1rem;
    margin-bottom: 5px;
}
.admin-dashboard-card span {
    color: #80666e;
    font-size: .82rem;
}
.admin-dashboard-card.is-active {
    color: #fff;
    border-color: transparent;
    background: linear-gradient(135deg, #6d3445, #9f5167);
}
.admin-dashboard-card.is-active span { color: rgba(255,255,255,.82); }

.admin-content-section {
    display: grid;
    gap: 16px;
}

.admin-active-content-anchor {
    height: 1px;
    scroll-margin-top: 16px;
}

.admin-back-to-top {
    position: fixed;
    right: 14px;
    bottom: 18px;
    z-index: 120;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: 1px solid rgba(109, 52, 69, .20);
    border-radius: 50%;
    background: linear-gradient(135deg, #7c4356, #9d4763);
    color: #fff;
    box-shadow: 0 8px 22px rgba(83, 48, 58, .22);
    font: inherit;
    font-size: 1.35rem;
    font-weight: 900;
    line-height: 1;
    cursor: pointer;
    transition:
        transform .16s ease,
        opacity .16s ease,
        box-shadow .16s ease;
}

.admin-back-to-top:hover {
    transform: translateY(-2px);
    box-shadow: 0 11px 26px rgba(83, 48, 58, .28);
}

.admin-back-to-top:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .24);
    outline-offset: 3px;
}

@media (max-width: 560px) {
    .admin-back-to-top {
        right: 12px;
        bottom: 14px;
        width: 42px;
        height: 42px;
        font-size: 1.25rem;
    }
}
`;
