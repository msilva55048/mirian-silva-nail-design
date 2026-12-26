import {normalizeBrazilianWhatsAppNumber} from "../../shared/whatsapp";

/** Telefone da cliente: tocar abre a conversa no WhatsApp. Número inválido fica só como texto. */
export function WhatsAppPhone({phone}: {phone: string}) {
    const number = normalizeBrazilianWhatsAppNumber(phone);
    if (!number) return <>{phone}</>;
    return (
        <a className="admin-whatsapp-phone" href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer"
           aria-label={`Abrir o WhatsApp de ${phone}`} onClick={(event) => event.stopPropagation()}>
            {phone}
        </a>
    );
}
