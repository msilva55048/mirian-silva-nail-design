import {formatCurrency} from "../../../shared/domain";
import {type AdminPanelModel} from "../hooks/useAdminPanel";

/** Financeiro. */
export function FinanceView({admin}: {admin: AdminPanelModel}) {
    const {
        financeAppointmentCount, financeMonth, financeMonthLabel, financeMonthOptions, financeMonthPickerOpen,
        financeReceivableCents, financeReceivedCents, financeServiceSummary, setFinanceMonth,
        setFinanceMonthPickerOpen,
    } = admin;

    return (
        <section className="admin-finance admin-finance-redesign">
            <div className="admin-finance-toolbar admin-finance-toolbar--centered">
                <div className="admin-finance-month-select">
                    <button type="button" className={financeMonthPickerOpen ? "is-open" : ""} aria-expanded={financeMonthPickerOpen} onClick={() => setFinanceMonthPickerOpen((open) => !open)}>{financeMonthLabel}<span aria-hidden="true">⌄</span></button>
                    {financeMonthPickerOpen && <div className="admin-finance-month-options" role="listbox" aria-label="Escolher mês">
                        {financeMonthOptions.map((option) => <button type="button" key={option.value} role="option" aria-selected={financeMonth === option.value} className={financeMonth === option.value ? "is-selected" : ""} onClick={() => { setFinanceMonth(option.value); setFinanceMonthPickerOpen(false); }}>{option.label}</button>)}
                    </div>}
                </div>
            </div>
            <section className="admin-finance-metrics" aria-label={"Resumo financeiro de " + financeMonthLabel}>
                <article className="admin-finance-metric"><div><span>Valor recebido</span><i>R$</i></div><strong>{formatCurrency(financeReceivedCents)}</strong><small>Atendimentos realizados</small></article>
                <article className="admin-finance-metric"><div><span>Valor a receber</span><i>◷</i></div><strong>{formatCurrency(financeReceivableCents)}</strong><small>Atendimentos agendados</small></article>
                <article className="admin-finance-metric"><div><span>Agendamentos do mês</span><i>✿</i></div><strong>{financeAppointmentCount}</strong><small>Realizados e agendados</small></article>
            </section>
            <section className="admin-finance-services-card">
                <div className="admin-finance-services-card__heading"><h2>Resumo por serviço</h2><span>{financeMonthLabel}</span></div>
                {financeServiceSummary.length ? financeServiceSummary.map((service) => (
                    <article className="admin-finance-service-row" key={service.serviceName}>
                        <div><strong>{service.serviceName}</strong><span>{service.completedCount} realizado(s) · {service.scheduledCount} agendado(s)</span></div>
                        <strong>{formatCurrency(service.completedCents + service.scheduledCents)}</strong>
                    </article>
                )) : <p className="admin-finance-empty">Nenhum agendamento neste mês.</p>}
            </section>
        </section>
    );
}
