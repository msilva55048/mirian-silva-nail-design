import {formatBrazilianPhone} from "../../../shared/domain";
import ProfilePhoto from "../../shared/ProfilePhoto";
import {getClientReactivationWhatsAppUrl} from "../clientReactivation";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {formatAdminDate, getAppointmentEndDateTime, normalizePhoneForWhatsApp} from "../utils";

/** Clientes. */
export function ClientsView({admin}: {admin: AdminPanelModel}) {
    const {
        adminClientProfiles, adminNow, beginAppointmentSwap, chooseFirstSwapAppointment,
        chooseSecondSwapAppointment, clientAppointmentFilter, clientCategoryCount, clientPendingRemoval,
        clients, clientSearch, closeAppointmentSwap, confirmAppointmentCession, confirmAppointmentSwap,
        createAdminClient, deleteClient, deletingClientKey, expandedClientCardKey, filteredClients,
        getAppointmentStatusLabel, getSwappableAppointments, isCreatingClient, isSwapping, newClientEmail,
        newClientError, newClientName, newClientPhone, newClientSuccess, normalizeClientPhone, openClientEditor,
        openClientHistory, openNailRecordForClient, openPasswordReset, openSwapClientAppointments,
        setAdminClientProfiles, setAdminView, setAgendaDate, setAppointmentSearch, setClientAppointmentFilter,
        setClientPendingRemoval, setClientSearch, setExpandedClientCardKey, setNewClientEmail,
        setNewClientError, setNewClientName, setNewClientPhone, setNewClientSuccess,
        setPendingAppointmentNavigationId, setShowClientCreateForm, setSwapClientSearch, showClientCreateForm,
        swapClientCandidates, swapClientSearch, swapError, swapFirstAppointment, swapFirstClient,
        swapSecondAppointment, swapSecondClient, swapStep,
    } = admin;

    return (
        <section className="admin-clients admin-clients--redesigned">
            <div className="admin-clients__toolbar">
                <div className="admin-clients__header"><div><span className="admin-clients__eyebrow">Painel administrativo</span><h2>Clientes</h2></div></div>
                <button className="admin-clients__new-button" type="button" aria-expanded={showClientCreateForm} onClick={() => { setShowClientCreateForm((current) => !current); setNewClientError(""); setNewClientSuccess(""); }}>
                    {showClientCreateForm ? "× Cancelar" : "+ Nova cliente"}
                </button>
            </div>
            {newClientSuccess && <p className="admin-clients__create-success" role="status">{newClientSuccess}</p>}
            {showClientCreateForm && <form className="admin-client-create-form" onSubmit={(event) => void createAdminClient(event)}>
                <div className="admin-client-create-form__heading"><div><h3>Nova cliente</h3><p>Cadastre os dados básicos. Ela poderá criar o acesso depois com o mesmo telefone.</p></div></div>
                <label>Nome completo<input autoFocus value={newClientName} onChange={(event) => setNewClientName(event.target.value)} autoComplete="name" placeholder="Nome da cliente" required /></label>
                <label>Telefone / WhatsApp<input value={newClientPhone} onChange={(event) => setNewClientPhone(formatBrazilianPhone(event.target.value))} autoComplete="tel" inputMode="numeric" maxLength={15} placeholder="(00) 00000-0000" required /></label>
                <label>E-mail <span>(opcional)</span><input type="email" value={newClientEmail} onChange={(event) => setNewClientEmail(event.target.value)} autoComplete="email" placeholder="cliente@email.com" /></label>
                {newClientError && <p className="admin-client-create-form__error" role="alert">{newClientError}</p>}
                <div className="admin-client-create-form__actions"><button type="button" onClick={() => setShowClientCreateForm(false)} disabled={isCreatingClient}>Cancelar</button><button type="submit" disabled={isCreatingClient}>{isCreatingClient ? "Salvando..." : "Cadastrar cliente"}</button></div>
            </form>}
            <div className="admin-clients__metrics" aria-label="Resumo de clientes">
                <button type="button" className={`admin-clients__metric${clientAppointmentFilter === "all" ? " is-active" : ""}`} aria-pressed={clientAppointmentFilter === "all"} onClick={() => setClientAppointmentFilter("all")}><span>Clientes cadastradas</span><strong>{clients.length}</strong><small>Total de perfis cadastrados</small></button>
                <button type="button" className={`admin-clients__metric${clientAppointmentFilter === "with" ? " is-active" : ""}`} aria-pressed={clientAppointmentFilter === "with"} onClick={() => setClientAppointmentFilter("with")}><span>Com agendamento</span><strong>{clients.filter((client) => Boolean(client.nextAppointment)).length}</strong><small>Presentes na agenda</small></button>
                <button type="button" className={`admin-clients__metric${clientAppointmentFilter === "without" ? " is-active" : ""}`} aria-pressed={clientAppointmentFilter === "without"} onClick={() => setClientAppointmentFilter("without")}><span>Sem agendamento</span><strong>{clients.filter((client) => !client.nextAppointment).length}</strong><small>Sem horário futuro</small></button>
            </div>
            <div className="admin-clients__list-panel">
            <div className="admin-clients__list-toolbar"><span>{clientCategoryCount} {clientCategoryCount === 1 ? "cliente cadastrada" : "clientes cadastradas"}</span><label className="admin-clients__search"><span aria-hidden="true">⌕</span><input id="admin-clients-search" value={clientSearch} onChange={(event) => setClientSearch(event.target.value)} placeholder="Buscar nome ou telefone" aria-label="Buscar nome ou telefone"/></label></div>
            <div className="admin-clients__table-head"><span>Cliente</span><span>Telefone</span></div>
            <div className="admin-clients__grid">
                {filteredClients.map((client) => {
                    const reactivationWhatsAppUrl = getClientReactivationWhatsAppUrl(client, adminNow);
                    const realized = client.appointments.filter(
                        (item) =>
                            item.status !== "cancelled" &&
                            item.status !== "no-show" &&
                            (
                                item.status === "completed" ||
                                getAppointmentEndDateTime(item).getTime() <=
                                adminNow.getTime()
                            ),
                    ).length;

                    const scheduled = client.appointments.filter(
                        (item) =>
                            item.status !== "cancelled" &&
                            item.status !== "no-show" &&
                            item.status !== "completed" &&
                            getAppointmentEndDateTime(item).getTime() >
                            adminNow.getTime(),
                    ).length;

                    const cancelled = client.appointments.filter(
                        (item) => item.status === "cancelled",
                    ).length;

                    const isExpandedClient =
                        expandedClientCardKey === client.key;
                    return (
                        <article
                            className={`admin-client-card admin-client-card--collapsible${isExpandedClient ? " is-expanded" : ""}`}
                            key={client.key}
                            id={`admin-client-card-${encodeURIComponent(client.key)}`}
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpandedClient}
                            onClick={() =>
                                setExpandedClientCardKey((current) =>
                                    current === client.key ? null : client.key,
                                )
                            }
                            onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    setExpandedClientCardKey((current) =>
                                        current === client.key ? null : client.key,
                                    );
                                }
                            }}
                        >
                            {!isExpandedClient ? (
                                <div className="admin-client-card__compact-summary">
                                    <ProfilePhoto profileId={adminClientProfiles.find((item) => normalizeClientPhone(item.phone ?? "") === normalizeClientPhone(client.phone))?.id ?? "unavailable"} name={client.name} path={adminClientProfiles.find((item) => normalizeClientPhone(item.phone ?? "") === normalizeClientPhone(client.phone))?.profile_photo_path} size={42} />
                                    <div className="admin-client-card__compact-main">
                                        <h3>{client.name}</h3>
                                        {reactivationWhatsAppUrl && <a
                                            className="admin-client-card__compact-whatsapp"
                                            href={reactivationWhatsAppUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label={`Abrir WhatsApp de ${client.name} com mensagem de manutenção`}
                                            onClick={(event) => event.stopPropagation()}
                                        >WhatsApp</a>}
                                    </div>
                                    <span className="admin-client-card__compact-phone">{client.phone || "Telefone não informado"}</span>
                                </div>
                            ) : (
                                <>
                                    <div className="admin-client-card__top">
                                        <div className="admin-client-card__photo-column">{(() => {const profile = adminClientProfiles.find((item) => normalizeClientPhone(item.phone ?? "") === normalizeClientPhone(client.phone)); return profile ? <ProfilePhoto profileId={profile.id} name={client.name} path={profile.profile_photo_path} editable viewable onSaved={(path) => setAdminClientProfiles((current) => current.map((item) => item.id === profile.id ? {...item, profile_photo_path: path} : item))} size={56} /> : <ProfilePhoto profileId="unavailable" name={client.name} size={56} />;})()}</div>

                                        <div>
                                            <h3>{client.name}</h3>
                                            <a
                                                href={`https://wa.me/${normalizePhoneForWhatsApp(client.phone)}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={(event) => event.stopPropagation()}
                                            >
                                                {client.phone}
                                            </a>
                                            <span>
                                                {client.email || "E-mail não informado"}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="admin-client-card__metrics">
                                        <div>
                                            <span>Atendimentos realizados</span>
                                            <strong>{realized}</strong>
                                        </div>
                                        <div>
                                            <span>Atendimentos agendados</span>
                                            <strong>{scheduled}</strong>
                                        </div>
                                        <div>
                                            <span>Atendimentos cancelados</span>
                                            <strong>{cancelled}</strong>
                                        </div>
                                    </div>

                                    {client.nextAppointment && (
                                        <div
                                            className="admin-client-card__next"
                                            role="button"
                                            tabIndex={0}
                                            aria-label={`Abrir agendamento de ${client.name} em ${formatAdminDate(client.nextAppointment.appointment_date)} às ${String(client.nextAppointment.start_time).slice(0, 5)}`}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setAppointmentSearch("");
                                                setAgendaDate(client.nextAppointment!.appointment_date);
                                                setPendingAppointmentNavigationId(client.nextAppointment!.id);
                                                setAdminView("agenda");
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key !== "Enter" && event.key !== " ") return;
                                                event.preventDefault();
                                                event.stopPropagation();
                                                setAppointmentSearch("");
                                                setAgendaDate(client.nextAppointment!.appointment_date);
                                                setPendingAppointmentNavigationId(client.nextAppointment!.id);
                                                setAdminView("agenda");
                                            }}
                                        >
                                            <span>Próximo</span>
                                            <strong>
                                                {formatAdminDate(
                                                    client.nextAppointment.appointment_date,
                                                )}{" "}
                                                às{" "}
                                                {String(
                                                    client.nextAppointment.start_time,
                                                ).slice(0, 5)}
                                            </strong>
                                            <small>{client.nextAppointment.service_name}</small>
                                        </div>
                                    )}

                                    <div
                                        className="admin-client-card__actions"
                                        onClick={(event) => event.stopPropagation()}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => openClientHistory(client)}
                                        >
                                            <span className="admin-client-card__action-icon" aria-hidden="true">◷</span><span className="admin-client-card__action-copy"><strong>Ver histórico</strong></span>
                                        </button>
                                        <button
                                            type="button"
                                            className="is-nail-record"
                                            onClick={() =>
                                                openNailRecordForClient(client)
                                            }
                                        >
                                            <span className="admin-client-card__action-icon" aria-hidden="true">✧</span><span className="admin-client-card__action-copy"><strong>Registrar estado da unha</strong></span>
                                        </button>
                                        <button
                                            type="button"
                                            className="is-secondary"
                                            onClick={() => openClientEditor(client)}
                                        >
                                            <span className="admin-client-card__action-icon" aria-hidden="true">✎</span><span className="admin-client-card__action-copy"><strong>Editar cadastro</strong></span>
                                        </button>
                                        <button type="button" onClick={() => openPasswordReset(client)}><span className="admin-client-card__action-icon" aria-hidden="true">↻</span><span className="admin-client-card__action-copy"><strong>Redefinir senha</strong></span></button>
                                        <button
                                            type="button"
                                            className="is-secondary"
                                            disabled={isSwapping}
                                            onClick={() => swapFirstClient?.key === client.key && swapStep ? closeAppointmentSwap() : beginAppointmentSwap(client)}
                                        >
                                            <span className="admin-client-card__action-icon" aria-hidden="true">⇄</span><span className="admin-client-card__action-copy"><strong>{swapFirstClient?.key === client.key && swapStep ? "Cancelar troca" : "Trocar com"}</strong></span>
                                        </button>
                                        <button
                                            type="button"
                                            className="is-danger"
                                            disabled={
                                                deletingClientKey === client.key
                                            }
                                            onClick={() => setClientPendingRemoval(client)}
                                        >
                                            {deletingClientKey === client.key
                                                ? "Excluindo..."
                                                : <><span className="admin-client-card__action-icon" aria-hidden="true">−</span><span className="admin-client-card__action-copy"><strong>Remover da lista</strong></span></>}
                                        </button>
                                        {clientPendingRemoval?.key === client.key && <div className="admin-client-remove-confirm" role="alertdialog" aria-label={`Confirmar remoção de ${client.name}`}><p>Remover <strong>{client.name}</strong> da lista? O histórico financeiro e os agendamentos serão preservados.</p><div><button type="button" onClick={() => setClientPendingRemoval(null)}>Cancelar</button><button type="button" disabled={deletingClientKey === client.key} onClick={() => void deleteClient(client)}>{deletingClientKey === client.key ? "Removendo..." : "Confirmar remoção"}</button></div></div>}
                                    </div>
                                    <div className="admin-client-flow-anchor" id={`admin-client-flow-${encodeURIComponent(client.key)}`}>
                                        {swapStep && swapFirstClient?.key === client.key && <section className="admin-client-swap-flow" aria-labelledby="swap-appointments-title" onClick={(event) => event.stopPropagation()}>
                                            <div className="admin-client-swap-flow__header"><div><h3 id="swap-appointments-title">Trocar horário</h3><p>{swapStep === "first" ? `Escolha qual agendamento de ${swapFirstClient.name} será alterado.` : swapStep === "client" ? `Agora escolha a cliente que receberá o horário de ${swapFirstClient.name}.` : swapStep === "second" ? `Escolha qual agendamento de ${swapSecondClient?.name ?? "outra cliente"} será trocado com o horário de ${swapFirstClient.name}.` : swapStep === "cede-confirm" ? `${swapSecondClient?.name ?? "A cliente selecionada"} não tem agendamento futuro. O horário será cedido a ela.` : "Confira os dois horários antes de confirmar a troca."}</p></div><button className="admin-modal__close" type="button" disabled={isSwapping} aria-label="Fechar troca" onClick={() => closeAppointmentSwap()}>×</button></div>
                                            <div className="admin-client-swap-flow__body">
                                                {swapStep === "first" && <div className="admin-client-swap-flow__choices">{getSwappableAppointments(swapFirstClient).map((appointment) => <button key={appointment.id} type="button" className="admin-swap-card" onClick={() => chooseFirstSwapAppointment(appointment)}><strong>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)}</strong><span>{appointment.service_name} · {getAppointmentStatusLabel(appointment.status)}</span></button>)}{getSwappableAppointments(swapFirstClient).length === 0 && <p>Essa cliente não possui agendamento futuro elegível para trocar.</p>}</div>}
                                                {swapStep === "client" && <><label className="admin-client-swap-search"><span aria-hidden="true">⌕</span><input value={swapClientSearch} onChange={(event) => setSwapClientSearch(event.target.value)} placeholder="Buscar cliente por nome ou telefone" aria-label="Buscar cliente por nome ou telefone" autoComplete="off" /></label><div className="admin-client-picker__results">{swapClientCandidates.map((other) => <button key={other.key} type="button" onClick={() => openSwapClientAppointments(other)}><strong>{other.name}</strong><small>{other.phone}{getSwappableAppointments(other).length === 0 ? " · Sem agendamento futuro" : ` · ${getSwappableAppointments(other).length} horário(s) para trocar`}</small></button>)}{swapClientCandidates.length === 0 && <p className="admin-client-swap-search__empty">Nenhuma cliente encontrada.</p>}</div></>}
                                                {swapStep === "second" && swapSecondClient && <div className="admin-client-swap-flow__choices">{getSwappableAppointments(swapSecondClient).map((appointment) => <button key={appointment.id} type="button" className="admin-swap-card" onClick={() => chooseSecondSwapAppointment(appointment, swapSecondClient)}><strong>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)}</strong><span>{appointment.service_name} · {getAppointmentStatusLabel(appointment.status)}</span></button>)}</div>}
                                                {swapStep === "confirm" && swapSecondClient && swapFirstAppointment && swapSecondAppointment && <><div className="admin-swap-confirm-card"><strong>Horários selecionados</strong><p>{swapFirstClient.name}: {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)} · {swapFirstAppointment.service_name}</p><p>{swapSecondClient.name}: {formatAdminDate(swapSecondAppointment.appointment_date)} às {String(swapSecondAppointment.start_time).slice(0, 5)} · {swapSecondAppointment.service_name}</p></div><div className="admin-swap-confirm-card"><strong>Depois da troca</strong><p>{swapFirstClient.name} ficará com {formatAdminDate(swapSecondAppointment.appointment_date)} às {String(swapSecondAppointment.start_time).slice(0, 5)}.</p><p>{swapSecondClient.name} ficará com {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)}.</p></div><div className="admin-client-swap-flow__actions"><button type="button" className="is-secondary" onClick={() => closeAppointmentSwap()}>Cancelar</button><button type="button" className="admin-primary-button" disabled={isSwapping} onClick={() => void confirmAppointmentSwap()}>{isSwapping ? "Trocando..." : "Confirmar troca"}</button></div></>}
                                                {swapStep === "cede-confirm" && swapSecondClient && swapFirstAppointment && <><div className="admin-swap-confirm-card"><strong>Cessão de horário</strong><p>{swapFirstClient.name} cederá {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)} · {swapFirstAppointment.service_name} para {swapSecondClient.name}.</p><p>{swapFirstClient.name} ficará sem esse agendamento e {swapSecondClient.name} passará a ocupar o horário.</p></div><div className="admin-client-swap-flow__actions"><button type="button" className="is-secondary" onClick={() => closeAppointmentSwap()}>Cancelar</button><button type="button" className="admin-primary-button" disabled={isSwapping} onClick={() => void confirmAppointmentCession()}>{isSwapping ? "Transferindo..." : "Confirmar cessão"}</button></div></>}
                                                {swapError && <p className="admin-form-error" role="alert">{swapError}</p>}
                                            </div>
                                        </section>}
                                    </div>
                                </>
                            )}
                        </article>
                    );
                })}
            </div>
            </div>
        </section>
    );
}
