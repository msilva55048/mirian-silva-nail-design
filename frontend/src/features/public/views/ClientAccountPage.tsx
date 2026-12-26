import {NailDate} from "./NailDate";
import {formatClientAppointmentDate} from "../../../shared/clientDate";
import {formatBrazilianPhone, formatDateForInput} from "../../../shared/domain";
import ProfilePhoto from "../../shared/ProfilePhoto";
import {ServicePicker} from "../../shared/ServicePicker";
import {WaitlistTimePicker} from "../../shared/WaitlistTimePicker";
import {formatWaitlistTimes, getWaitlistWeekDates, keepWaitlistTimes} from "../../../shared/waitlistTimes";
import {isClientBookingDateBlocked} from "../bookingDateRules";
import {type PublicSiteModel} from "../hooks/usePublicSite";
import {BirthDateProfileField} from "./BirthDateProfileField";

/** Agendamentos, lista de espera e indicações. */
export function ClientAccountPage({site}: {site: PublicSiteModel}) {
    const {
        cancelClientWaitlistRequest, clientAccountSection, clientAppointments, clientProfile, clientPushState,
        clientUserEmail, clientUserId, clientWaitlistDate, clientWaitlistError, clientWaitlistLoading,
        clientWaitlistMessage, clientWaitlistMonth, clientWaitlistRequests, clientWaitlistSaving,
        clientWaitlistServiceId, clientWaitlistServices, clientWaitlistTimes, createClientWaitlistRequest, setClientWaitlistTimes,
        getClientAppointmentDisplayStatus, getWaitlistWeek, hasOpportunityDeepLink, isClientAppointmentEditable,
        isLoadingClientAccount, isLoadingReferralSummary, logoutClient, openClientProfileEditor,
        openEditClientAppointment, referralSummary, setClientProfile, setClientWaitlistDate,
        setClientWaitlistError, setClientWaitlistMonth, setClientWaitlistServiceId, shareReferralOnWhatsApp,
        showClientAccount, toggleClientPush,
    } = site;

    return (
        showClientAccount && clientUserId && !hasOpportunityDeepLink && clientAccountSection !== "notifications" && (
            <div className="client-account-page-shell">
                <section className={`client-modal client-modal--account client-account-page-card${clientAccountSection === "referral" ? " client-modal--referral" : clientAccountSection === "appointments" ? " client-modal--appointments" : clientAccountSection === "profile" ? " client-modal--profile" : " client-modal--waitlist"}`}>
                    <span className="client-modal__eyebrow">{clientAccountSection === "referral" ? "Programa de indicação" : clientAccountSection === "appointments" ? "Área da cliente" : clientAccountSection === "profile" ? "Minha conta" : "Meus horários"}</span>
                    <h2>{clientAccountSection === "referral" ? "Indicar uma amiga" : clientAccountSection === "appointments" ? "Meus horários" : clientAccountSection === "profile" ? "Meu perfil" : clientAccountSection === "waitlist" ? "Lista de espera" : clientProfile ? `Olá, ${clientProfile.full_name.split(/\s+/)[0]}!` : "Sua conta"}</h2>

                    {isLoadingClientAccount ? (
                        <div className="client-account__empty">Carregando sua conta...</div>
                    ) : clientProfile ? (
                        <>
                            {clientAccountSection === "profile" && (
                            <div className="client-account__profile">
                                <ProfilePhoto profileId={clientProfile.id} name={clientProfile.full_name} path={clientProfile.profile_photo_path} editable onSaved={(path) => setClientProfile((current) => current ? {...current, profile_photo_path: path} : current)} size={84} />
                                <div><span>Nome</span><strong>{clientProfile.full_name}</strong></div>
                                <div><span>Telefone</span><strong>{formatBrazilianPhone(clientProfile.phone)}</strong></div>
                                <div><span>E-mail</span><strong>{clientProfile.email || clientUserEmail}</strong></div>
                                <BirthDateProfileField key={clientProfile.id} />
                                <div className="client-push-settings"><strong>Notificações push</strong><span>{clientPushState === "active" ? "Ativadas" : clientPushState === "ios-home-screen" ? "Adicione à Tela de Início para ativar" : clientPushState === "unsupported" ? "Indisponíveis neste navegador" : clientPushState === "blocked" ? "Bloqueadas no navegador" : "Desativadas"}</span><button type="button" onClick={() => { if (clientPushState !== "loading") void toggleClientPush(); }}>{clientPushState === "active" ? "Desativar" : "Ativar"}</button></div>
                            </div>
                            )}

                            {clientAccountSection === "referral" && isLoadingReferralSummary && !referralSummary && (
                                <div className="client-account__referral-summary">Carregando suas indicações...</div>
                            )}

                            {clientAccountSection === "referral" && referralSummary && (
                                <div
                                    className={`client-account__referral-summary${
                                        referralSummary.reward_status === "available"
                                            ? " is-ready"
                                            : referralSummary.reward_status === "reserved"
                                                ? " is-reserved"
                                                : ""
                                    }`}
                                >
                                    <strong>Indique uma amiga e ganhe 30% de desconto na sua próxima manutenção.</strong>
                                    {referralSummary.reward_status === "available" ? (
                                        <p>
                                            Seu desconto de 30% está disponível e será aplicado automaticamente na sua próxima manutenção. Depois de usar, você poderá conquistar outro indicando uma nova amiga.
                                        </p>
                                    ) : referralSummary.reward_status === "reserved" ? (
                                        <p>
                                            Seu desconto de 30% já está reservado para o próximo agendamento. Ele será consumido somente quando esse atendimento for realizado.
                                        </p>
                                    ) : referralSummary.pending_referrals > 0 ? (
                                        <p>
                                            Você tem {referralSummary.pending_referrals === 1 ? "uma amiga" : `${referralSummary.pending_referrals} amigas`} indicada{referralSummary.pending_referrals === 1 ? "" : "s"}. O desconto será liberado quando ela realizar o atendimento.
                                        </p>
                                    ) : (
                                        <p>
                                            Compartilhe seu link pelo WhatsApp. Quando a nova cliente agendar e realizar o serviço, você recebe 30% na próxima manutenção.
                                        </p>
                                    )}
                                </div>
                            )}

                            {clientAccountSection === "referral" && <button
                                className="client-account__referral-button"
                                type="button"
                                disabled={isLoadingReferralSummary}
                                onClick={() => void shareReferralOnWhatsApp()}
                            >
                                Compartilhar no WhatsApp
                            </button>}

                            {clientAccountSection === "profile" && <div className="client-account__actions">
                                <button
                                    className="client-account__edit-profile"
                                    type="button"
                                    onClick={openClientProfileEditor}
                                >
                                    <span className="client-account__edit-profile-icon">✎</span>
                                    <span>
                                        <strong>Editar perfil</strong>
                                        <small>Nome, telefone, e-mail e senha</small>
                                    </span>
                                    <span className="client-account__edit-profile-arrow">›</span>
                                </button>
                            </div>}

                            {clientAccountSection === "appointments" && <section className="client-account__section" id="client-account-appointments">
                                <h3 className="client-account__section-title">Agendamentos</h3>
                                {clientAppointments.length > 0 ? (
                                    <div className="client-account__appointments">
                                        {clientAppointments.map((appointment) => (
                                            <button
                                                className={
                                                    isClientAppointmentEditable(appointment)
                                                        ? "client-account__appointment is-editable"
                                                        : "client-account__appointment is-history"
                                                }
                                                key={appointment.id}
                                                type="button"
                                                disabled={!isClientAppointmentEditable(appointment)}
                                                onClick={() => openEditClientAppointment(appointment)}
                                            >
                                                <NailDate date={appointment.appointment_date} />
                                                <div>
                                                    <strong>{appointment.service_name}</strong>
                                                    <span>
                                                        {formatClientAppointmentDate(appointment.appointment_date)}
                                                        {!appointment.completion_recorded_without_time && <> às {String(appointment.start_time).slice(0, 5)}</>}
                                                    </span>
                                                    {referralSummary?.discounted_appointment_id === appointment.id && (
                                                        <span className={`client-account__appointment-discount is-${getClientAppointmentDisplayStatus(appointment).className}`}>
                                                            30% de desconto de indicação aplicado
                                                        </span>
                                                    )}
                                                    {isClientAppointmentEditable(appointment) && (
                                                        <span className="client-account__appointment-hint">
                                                            Toque para alterar dia, horário ou cancelar
                                                        </span>
                                                    )}
                                                </div>
                                                <span className={`client-account__status status-${getClientAppointmentDisplayStatus(appointment).className}`}>
                                                    {getClientAppointmentDisplayStatus(appointment).label}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="client-account__empty">
                                        Você ainda não possui agendamentos vinculados a esta conta.
                                    </div>
                                )}
                            </section>}

                            {clientAccountSection === "waitlist" && (
                                <section className="client-account__section">
                                    <h3 className="client-account__section-title">Lista de espera</h3>
                                    <ServicePicker services={clientWaitlistServices} value={clientWaitlistServiceId} onChange={(value) => { setClientWaitlistServiceId(value); setClientWaitlistError(""); }} />
                                    <h4>Escolha a semana</h4>
                                    <div className="client-month-calendar client-waitlist-calendar">
                                        <div className="client-month-calendar__header">
                                            <button className="client-week-picker__nav" type="button" onClick={() => setClientWaitlistMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mês anterior">‹</button>
                                            <strong>{clientWaitlistMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                            <button className="client-week-picker__nav" type="button" onClick={() => setClientWaitlistMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Próximo mês">›</button>
                                        </div>
                                        <div className="client-month-calendar__weekdays">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => <span key={day}>{day}</span>)}</div>
                                        <div className="client-month-calendar__grid">
                                            {Array.from({length: clientWaitlistMonth.getDay()}, (_, index) => <span key={`empty-${index}`} />)}
                                            {Array.from({length: new Date(clientWaitlistMonth.getFullYear(), clientWaitlistMonth.getMonth() + 1, 0).getDate()}, (_, index) => {
                                                const date = formatDateForInput(new Date(clientWaitlistMonth.getFullYear(), clientWaitlistMonth.getMonth(), index + 1));
                                                const isPast = date < formatDateForInput(new Date());
                                                const isBlocked = isClientBookingDateBlocked(date);
                                                return <button key={date} type="button" disabled={isPast || isBlocked} className={["client-month-calendar__day", clientWaitlistDate === date ? "is-selected" : "", !isPast && !isBlocked && getWaitlistWeekDates(clientWaitlistDate).includes(date) ? "is-week" : "", isPast ? "is-past" : "", isBlocked ? "is-blocked" : ""].filter(Boolean).join(" ")} onClick={() => { setClientWaitlistDate(date); setClientWaitlistTimes((times) => keepWaitlistTimes(times, date, formatDateForInput(new Date()))); setClientWaitlistError(""); }}>{index + 1}</button>;
                                            })}
                                        </div>
                                    </div>
                                    {clientWaitlistDate && <p>Semana de {getWaitlistWeek(clientWaitlistDate).start} a {getWaitlistWeek(clientWaitlistDate).end}, em qualquer dia.</p>}
                                    <WaitlistTimePicker date={clientWaitlistDate} today={formatDateForInput(new Date())} value={clientWaitlistTimes} onChange={(times) => { setClientWaitlistTimes(times); setClientWaitlistError(""); }} />
                                    {clientWaitlistError && <p className="client-auth-message is-error">{clientWaitlistError}</p>}
                                    {clientWaitlistMessage && <p className="client-auth-message is-success">{clientWaitlistMessage}</p>}
                                    <button type="button" className="client-account__referral-button client-waitlist-submit-button" disabled={clientWaitlistSaving || !clientWaitlistServiceId || !clientWaitlistDate || !clientWaitlistTimes.length} onClick={() => void createClientWaitlistRequest()}>{clientWaitlistSaving ? "Entrando..." : "Entrar na lista de espera"}</button>
                                    <h4>Minhas solicitações</h4>
                                    {clientWaitlistLoading ? <p>Carregando...</p> : clientWaitlistRequests.filter((request) => request.status === "active").length === 0 ? <div className="client-account__empty">Nenhuma solicitação encontrada.</div> : clientWaitlistRequests.filter((request) => request.status === "active").map((request) => <article className="client-waitlist-request" key={request.id}><strong>{request.service_name_snapshot}</strong><span>Semana: {new Date(`${request.week_start}T12:00:00`).toLocaleDateString("pt-BR")} a {new Date(`${request.week_end}T12:00:00`).toLocaleDateString("pt-BR")}</span>{request.preferred_times?.length ? <span>Horários: {formatWaitlistTimes(request.preferred_times)}</span> : null}<span>Na lista de espera</span><button type="button" onClick={() => void cancelClientWaitlistRequest(request)}>Sair da lista</button></article>)}
                                </section>
                            )}

                            {clientAccountSection === "profile" && <button
                                className="client-account__logout"
                                type="button"
                                onClick={() => void logoutClient()}
                            >
                                Sair da conta
                            </button>}
                        </>
                    ) : (
                        <div className="client-account__empty">
                            Sua conta está autenticada, mas o perfil ainda não foi vinculado. Saia e entre novamente; se continuar, fale com a Mirian.
                        </div>
                    )}
                </section>
            </div>
        )
    );
}
