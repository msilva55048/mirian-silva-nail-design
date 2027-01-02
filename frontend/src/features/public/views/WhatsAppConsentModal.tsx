import {useEffect, useState} from "react";
import {supabase} from "../../../lib/supabase";
import {fetchMyBirthDate, maskBirthDate, parseBirthDate, saveMyBirthDate} from "../birthDate";

type Pending = {userId: string; consent: boolean; birthDate: boolean};

/**
 * Pede a autorização do WhatsApp e a data de nascimento, só o que ainda faltar.
 * Obrigatório: sem fechar e sem recusar, até preencher a data e dar o aceite.
 */
export function WhatsAppConsentModal({userId}: {userId: string}) {
    const [pending, setPending] = useState<Pending | null>(null);
    const [birthDraft, setBirthDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        void Promise.all([supabase.rpc("should_ask_whatsapp_opt_in"), fetchMyBirthDate()]).then(([ask, birth]) => {
            // Sem saber se a data existe, não pede nada: o aceite depende dela.
            if (!active || birth === undefined) return;
            const consent = !ask.error && ask.data === true;
            const birthDate = birth === null;
            if (consent || birthDate) setPending({userId, consent, birthDate});
        });
        return () => { active = false; };
    }, [userId]);

    if (!pending || pending.userId !== userId) return null;
    const {consent, birthDate} = pending;

    async function confirm() {
        const iso = birthDate ? parseBirthDate(birthDraft) : null;
        // Enquanto faltar a data, não há aceite.
        if (birthDate && !iso) {
            setError("Digite a data completa, por exemplo 05/03/1970.");
            return;
        }
        setSaving(true);
        setError("");
        let saved = iso ? await saveMyBirthDate(iso) : true;
        if (saved && consent) {
            const {data, error: rpcError} = await supabase.rpc("accept_whatsapp_reminders");
            saved = !rpcError && data === true;
        }
        setSaving(false);
        if (saved) setPending(null);
        else setError("Não foi possível salvar agora. Tente novamente.");
    }

    return (
        <div className="client-reminder-overlay" style={{zIndex: 30000}} role="presentation">
            <section className="client-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="whatsapp-consent-title">
                <header className="client-reminder-modal__header">
                    <img src="/logo-mirian.png?v=3" alt="" />
                    <div><strong>Mirian Silva</strong><span>Nail Designer</span></div>
                </header>
                <div className="client-reminder-modal__body">
                    <h1 id="whatsapp-consent-title">{consent ? "Seus horários pelo WhatsApp" : "Quando é o seu aniversário?"}</h1>
                    {consent && <>
                        <p>Quer receber no WhatsApp as confirmações, os avisos dos seus agendamentos e uma mensagem no seu aniversário?</p>
                        <p>Se quiser parar de receber, é só avisar a Mirian.</p>
                    </>}
                    {birthDate && <>
                        <p><label htmlFor="consent-birth-date">Sua data de nascimento</label></p>
                        <input id="consent-birth-date" type="text" inputMode="numeric" autoComplete="bday" placeholder="dd/mm/aaaa" value={birthDraft} onChange={(event) => { setBirthDraft(maskBirthDate(event.target.value)); setError(""); }} style={{font: "inherit", fontSize: "1.1rem", padding: "12px 14px", borderRadius: 14, border: "1px solid #dca997", width: "100%", boxSizing: "border-box", marginBottom: 8}} />
                        <p><small>Confira antes de salvar: depois, só a Mirian pode mudar.</small></p>
                    </>}
                    {error && <p className="client-auth-message is-error">{error}</p>}
                    <button type="button" className="client-reminder-modal__action" disabled={saving || (birthDate && !parseBirthDate(birthDraft))} onClick={() => void confirm()}>{saving ? "Salvando..." : consent ? "Quero receber" : "Salvar"}</button>
                </div>
            </section>
        </div>
    );
}
