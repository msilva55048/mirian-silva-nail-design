import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Aviso de vaga da lista de espera. */
export function OpportunityModal({site}: {site: PublicSiteModel}) {
    const {
        claimClientOpportunity, clientOpportunity, clientOpportunityClaiming, clientOpportunityError,
        clientOpportunityLoading, dismissClientOpportunity, shouldShowOpportunityModal,
    } = site;

    return (
        shouldShowOpportunityModal && (
            <div className="client-reminder-overlay" role="presentation">
                <section className="client-reminder-modal waitlist-opportunity-modal" role="dialog" aria-modal="true" aria-labelledby="waitlist-opportunity-title">
                    <header className="client-reminder-modal__header">
                        <img src="/logo-mirian.png?v=3" alt="" />
                        <div><strong>Mirian Silva</strong><span>Nail Designer</span></div>
                    </header>
                    <div className="client-reminder-modal__body">
                        <h1 id="waitlist-opportunity-title">Vaga disponível na sua semana 💅</h1>
                        {clientOpportunityLoading ? (
                            <p>Verificando uma vaga compatível com a sua lista de espera...</p>
                        ) : clientOpportunity?.available ? (
                            <>
                                <p>Surgiu uma vaga compatível com a sua lista de espera. Se desejar, confirme abaixo para reservar este horário.</p>
                                <dl>
                                    <div><dt>Serviço</dt><dd>{clientOpportunity.service_name}</dd></div>
                                    <div><dt>Dia</dt><dd>{new Date(`${clientOpportunity.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}</dd></div>
                                    <div><dt>Horário</dt><dd>{String(clientOpportunity.start_time).slice(0, 5)}</dd></div>
                                </dl>
                                {clientOpportunityError && <p className="booking-modal__error">{clientOpportunityError}</p>}
                                <div className="waitlist-opportunity-modal__actions">
                                    <button type="button" className="booking-modal__button primary-action" disabled={clientOpportunityClaiming} onClick={() => void claimClientOpportunity()}>{clientOpportunityClaiming ? "Confirmando..." : "Confirmar agendamento"}</button>
                                    <button type="button" className="client-reminder-modal__action waitlist-opportunity-modal__decline" disabled={clientOpportunityClaiming} onClick={() => void dismissClientOpportunity()}>Recusar agendamento</button>
                                </div>
                            </>
                        ) : (
                            <>
                                <p>{clientOpportunityError || "Esta vaga não está mais disponível."}</p>
                                <button type="button" className="client-reminder-modal__action waitlist-opportunity-modal__decline" onClick={() => void dismissClientOpportunity()}>Recusar agendamento</button>
                            </>
                        )}
                    </div>
                </section>
            </div>
        )
    );
}
