import {formatBrazilianPhone} from "../../../shared/domain";
import ProfilePhoto from "../../shared/ProfilePhoto";
import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Início e perfil da cliente. */
const weekdayAndTime = (date: string, time: string) => {
    const weekday = new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", {weekday: "long"});
    return `${weekday[0].toUpperCase()}${weekday.slice(1)} às ${time.slice(0, 5)}`;
};

const monthName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", {month: "long"});

export function ClientHome({site}: {site: PublicSiteModel}) {
    const {
        clientAccountSection, clientProfile, clientUserEmail, isClientHomeVisible, logoutClient,
        nextClientAppointment, openClientAppointments, openClientProfileEditor, services, setClientProfile,
        startNewClientBooking,
    } = site;

    // Só é desenhada com o cadastro carregado.
    if (!clientProfile) return null;

    return (
        isClientHomeVisible ? <>
        {nextClientAppointment && <section className="client-next-appointment" aria-live="polite">
            {nextClientAppointment ? (
                <>
                    <span className="client-next-appointment__nail" aria-hidden="true">
                        <b>{nextClientAppointment.appointment_date.slice(8, 10)}</b>
                        <span>{monthName(nextClientAppointment.appointment_date)}</span>
                    </span>
                    <p>Seu próximo horário</p>
                    <strong>{weekdayAndTime(nextClientAppointment.appointment_date, nextClientAppointment.start_time)}</strong>
                    <b>{nextClientAppointment.service_name}</b>
                    {nextClientAppointment.confirmation_sent_at && <span className="client-next-appointment__details">Confirmado</span>}
                    <button type="button" onClick={openClientAppointments}>Ver meus horários</button>
                </>
            ) : null}
        </section>}

        <section className="services" id="servicos">
            <div className="services__grid">
                {services.map((service) => (
                    <article className="service-card" key={service.name}>
                        <div className="service-card__content"><h3>{service.name}</h3>
                        </div>
                        <div className="service-card__footer">
                            <div><span>Duração</span><strong>{service.duration}</strong></div>
                            <div><span>Valor</span><strong>{service.price}</strong></div>
                        </div>
                        <button
                            type="button"
                            className="service-card__button"
                            onClick={() => {
                                startNewClientBooking(service.name);
                            }}
                        >
                            Agendar
                        </button>
                    </article>
                ))}
            </div>
        </section>
        </> : clientAccountSection === "profile" ? (
            <section className="client-profile-dashboard" aria-labelledby="client-profile-title">
                <div className="client-profile-dashboard__summary">
                    <ProfilePhoto profileId={clientProfile.id} name={clientProfile.full_name} path={clientProfile.profile_photo_path} editable onSaved={(path) => setClientProfile((current) => current ? {...current, profile_photo_path: path} : current)} size={96} />
                    <h2 id="client-profile-title">{clientProfile.full_name}</h2>
                    <p>{formatBrazilianPhone(clientProfile.phone)}</p>
                    <button className="client-profile-dashboard__edit" type="button" onClick={openClientProfileEditor}>Editar dados</button>
                    <button className="client-profile-dashboard__logout" type="button" onClick={() => void logoutClient()}>Sair</button>
                </div>
                <section className="client-profile-dashboard__details" aria-label="Dados pessoais">
                    <header>
                        <h3>Dados pessoais</h3>
                    </header>
                    <div><span>Nome completo</span><strong>{clientProfile.full_name}</strong></div>
                    <div><span>Telefone</span><strong>{formatBrazilianPhone(clientProfile.phone)}</strong></div>
                    <div><span>E-mail</span><strong>{clientProfile.email || clientUserEmail}</strong></div>
                </section>
            </section>
        ) : null
    );
}
