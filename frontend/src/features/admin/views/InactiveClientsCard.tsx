import {getClientReactivationWhatsAppUrl, getDaysSinceLastVisit} from "../clientReactivation";
import {type AdminClient} from "../types";

/** Clientes há 30 dias ou mais sem agendar. A mensagem sai do WhatsApp da Mirian. */
export function InactiveClientsCard({clients, today}: {clients: AdminClient[]; today: Date}) {
    const inactive = clients
        .map((client) => ({client, days: getDaysSinceLastVisit(client, today)}))
        .filter((item): item is {client: AdminClient; days: number} => item.days !== null && item.days >= 30)
        .sort((a, b) => a.days - b.days || a.client.name.localeCompare(b.client.name, "pt-BR"));

    if (!inactive.length) return <p>Nenhuma cliente há 30 dias sem agendar.</p>;
    return <>{inactive.map(({client, days}) => {
        const url = getClientReactivationWhatsAppUrl(client, today);
        return <div className="notification-card__notice notification-card__client" key={client.key}>
            <div><strong>{client.name}</strong><small>Último atendimento há {days} dias</small></div>
            {url && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${client.name} com mensagem de manutenção`}>WhatsApp</a>}
        </div>;
    })}</>;
}
