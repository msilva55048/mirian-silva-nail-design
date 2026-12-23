export const adminEnhancementFinanceStyles = `
/* Financeiro */
.admin-finance {
    display: grid;
    gap: 20px;
}

.admin-finance__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 20px;
    padding: 22px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.95);
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.07);
}

.admin-finance__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #9a5368;
    font-size: 0.72rem;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
}

.admin-finance__header h2,
.admin-finance__services h3 {
    margin: 0;
    color: #35272c;
}

.admin-finance__header p,
.admin-finance__services p {
    margin: 7px 0 0;
    color: #755961;
}

.admin-finance-month-picker {
    position: relative;
    width: min(100%, 430px);
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    overflow: visible;
}

.admin-finance-month-picker__quick {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) 52px;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
}

.admin-finance-month-picker__quick > button {
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    border: 1px solid #ceb0ba;
    border-radius: 14px;
    background: #fcf0f2;
    color: #7b4053;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}

.admin-finance-month-picker__selected {
    display: grid !important;
    grid-template-columns: 42px minmax(0, 1fr) 30px !important;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    min-height: 58px;
    padding: 9px 12px !important;
    box-sizing: border-box;
    overflow: hidden;
    text-align: left;
    background:
        linear-gradient(135deg, #f9e4e8, #efd5de) !important;
    box-shadow: 0 8px 22px rgba(103, 57, 72, .07);
    transition: border-color .18s ease, box-shadow .18s ease;
}

.admin-finance-month-picker__selected.is-open {
    border-color: #b8798d !important;
    box-shadow: 0 10px 28px rgba(103, 57, 72, .12);
}

.admin-finance-month-picker__icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: #efdce2;
    font-size: 1.05rem;
}

.admin-finance-month-picker__selected-text {
    min-width: 0;
    display: grid;
    gap: 2px;
    text-transform: capitalize;
}

.admin-finance-month-picker__selected-text small {
    color: #9b7d87;
    font-size: .62rem;
    font-weight: 850;
    text-transform: uppercase;
    letter-spacing: .07em;
}

.admin-finance-month-picker__selected-text strong {
    display: block;
    max-width: 100%;
    color: #623a48;
    font-size: .9rem;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.admin-finance-month-picker__chevron {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: #fff;
    color: #854d5f;
}

.admin-finance-month-panel {
    position: absolute;
    z-index: 30;
    top: calc(100% + 10px);
    left: 0;
    right: 0;
    display: grid;
    gap: 14px;
    padding: 16px;
    border: 1px solid #dfcbd1;
    border-radius: 20px;
    background: #fff;
    box-shadow: 0 20px 50px rgba(72, 39, 51, .16);
}

.admin-finance-month-panel__header {
    display: grid;
    grid-template-columns: 42px 1fr 42px;
    align-items: center;
    gap: 10px;
}

.admin-finance-month-panel__header strong {
    text-align: center;
    color: #543740;
    font-size: 1rem;
}

.admin-finance-month-panel__header button,
.admin-finance-month-panel__current {
    border: 1px solid #d5bbc3;
    border-radius: 11px;
    background: #f8e3e9;
    color: #814b5d;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}

.admin-finance-month-panel__header button {
    height: 40px;
}

.admin-finance-month-panel__grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
}

.admin-finance-month-panel__grid button {
    min-height: 64px;
    display: grid;
    place-items: center;
    gap: 3px;
    border: 1px solid #eacdd5;
    border-radius: 14px;
    padding: 8px;
    background: #f9e4e8;
    color: #70505a;
    font: inherit;
    cursor: pointer;
}

.admin-finance-month-panel__grid button span {
    color: #a4828c;
    font-size: .63rem;
    font-weight: 850;
    text-transform: uppercase;
}

.admin-finance-month-panel__grid button strong {
    font-size: .76rem;
}

.admin-finance-month-panel__grid button.is-selected {
    border-color: #9a5368;
    background: linear-gradient(135deg, #89445b, #74384b);
    color: #fff;
    box-shadow: 0 7px 18px rgba(116, 56, 75, .18);
}

.admin-finance-month-panel__grid button.is-selected span {
    color: rgba(255,255,255,.78);
}

.admin-finance-month-panel__current {
    width: 100%;
    min-height: 42px;
}

`;
