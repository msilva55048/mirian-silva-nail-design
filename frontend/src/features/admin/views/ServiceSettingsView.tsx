import {formatCurrency, formatDuration} from "../../../shared/domain";
import {type AdminPanelModel} from "../hooks/useAdminPanel";

/** Configuração de serviços. */
export function ServiceSettingsView({admin}: {admin: AdminPanelModel}) {
    const {
        adminServices, deleteAdminService, deletingServiceId, editingServiceId, openServiceEditor,
        resetServiceForm, saveServiceFromForm, savingServiceId, serviceAvailabilitySavingId,
        serviceFormDuration, serviceFormName, serviceFormPrice, servicePendingDeleteId, setServiceFormDuration,
        setServiceFormName, setServiceFormPrice, setServicePendingDeleteId, setSettingsError,
        setSettingsSuccess, setShowServiceForm, settingsError, settingsSuccess, showServiceForm,
        toggleServiceAvailability,
    } = admin;

    return (
        <section className="admin-settings admin-service-manager admin-service-manager--redesigned">
            <div className="admin-service-page-heading">
                <h2>Configuração de serviços</h2>
                {!showServiceForm && <button type="button" onClick={() => { resetServiceForm(); setSettingsError(""); setSettingsSuccess(""); setShowServiceForm(true); }}>＋ Novo serviço</button>}
            </div>
            {settingsError && <p className="admin-settings__message admin-settings__message--error" role="alert">{settingsError}</p>}
            {settingsSuccess && <p className="admin-settings__message admin-settings__message--success" role="status">{settingsSuccess}</p>}
            {showServiceForm && <section id="admin-service-form" className="admin-service-entry">
                <div className="admin-service-entry__heading"><div><span>{editingServiceId !== null ? "EDITAR SERVIÇO" : "NOVO SERVIÇO"}</span><h3>{editingServiceId !== null ? "Editar serviço" : "Novo serviço"}</h3></div><button type="button" className="admin-service-entry__close" disabled={savingServiceId !== null} onClick={resetServiceForm} aria-label="Fechar cadastro">×</button></div>
                <div className="admin-service-entry__fields">
                    <label><span>Nome do serviço</span><input type="text" value={serviceFormName} onChange={(event) => setServiceFormName(event.target.value)} placeholder="Ex.: Esmaltação em Gel" /></label>
                    <label><span>Valor (R$)</span><div className="admin-service-entry__price"><span>R$</span><input type="text" inputMode="decimal" value={serviceFormPrice} onChange={(event) => setServiceFormPrice(event.target.value.replace(/[^0-9,.]/g, ""))} placeholder="0,00" /></div></label>
                    <label><span>Duração (minutos)</span><div className="admin-service-entry__duration"><input type="number" min="1" step="1" value={serviceFormDuration} onChange={(event) => setServiceFormDuration(event.target.value)} placeholder="90" /><span>minutos</span></div></label>
                </div>
                <div className="admin-service-entry__actions"><button type="button" className="is-secondary" disabled={savingServiceId !== null} onClick={resetServiceForm}>Cancelar</button><button type="button" className="admin-service-entry__save" disabled={savingServiceId !== null} onClick={() => void saveServiceFromForm()}>{savingServiceId !== null ? "Salvando..." : editingServiceId !== null ? "Salvar alterações" : "Adicionar serviço"}</button></div>
            </section>}
            <section className="admin-service-list-section">
                <div className="admin-service-list-section__heading"><div><span>SERVIÇOS CADASTRADOS</span><h3>Serviços disponíveis</h3></div><strong>{adminServices.length}</strong></div>
                <div className="admin-service-cards">
                    {adminServices.map((service) => {
                        const category = /reparo/i.test(service.name) ? "REPARO" : "ESMALTAÇÃO";
                        return <article className="admin-service-card" key={service.id}>
                            <span className="admin-service-card__category">{category}</span>
                            <h3>{service.name}</h3>
                            <p>Duração · {formatDuration(service.duration_minutes)}</p>
                            <div className="admin-service-card__footer"><strong>{formatCurrency(service.price_cents)}</strong><span className={`admin-service-card__status${service.is_active ? " is-active" : ""}`}>{service.is_active ? "Disponível" : "Indisponível"}</span></div>
                            <div className="admin-service-card__actions"><button type="button" onClick={() => openServiceEditor(service)}>Editar</button><button type="button" disabled={serviceAvailabilitySavingId === service.id} aria-label={`${service.is_active ? "Desativar" : "Ativar"} ${service.name}`} onClick={() => void toggleServiceAvailability(service)}>{serviceAvailabilitySavingId === service.id ? "Salvando..." : "Disponibilidade"}</button><button type="button" className="is-delete" disabled={deletingServiceId === service.id} onClick={() => setServicePendingDeleteId((current) => current === service.id ? null : service.id)}>{deletingServiceId === service.id ? "Excluindo..." : "Excluir"}</button></div>
                            {servicePendingDeleteId === service.id && <div className="admin-service-delete-confirm"><span>Excluir este serviço? Ele deixará de aparecer para as clientes.</span><button type="button" onClick={() => setServicePendingDeleteId(null)} disabled={deletingServiceId === service.id}>Cancelar</button><button type="button" onClick={() => void deleteAdminService(service)} disabled={deletingServiceId === service.id}>{deletingServiceId === service.id ? "Excluindo..." : "Confirmar exclusão"}</button></div>}
                        </article>;
                    })}
                </div>
            </section>
        </section>
    );
}
