import {useEffect, useState} from "react";
import {supabase} from "../../../lib/supabase";
import {fetchMyBirthDate, maskBirthDate, parseBirthDate, saveMyBirthDate} from "../birthDate";

const SNOOZE_DAYS = 7;
const snoozeKey = (userId: string) => `whatsapp-consent-snooze:${userId}`;

function isSnoozed(userId: string) {
    try {
        return Number(localStorage.getItem(snoozeKey(userId))) > Date.now();
    } catch {
        return false;
    }
}

type Pending = {userId: string; consent: boolean; birthDate: boolean};

/**
 * Pede a autorização do WhatsApp e a data de nascimento, só o que ainda faltar.
 * A autorização volta a cada entrada até a cliente aceitar; só o pedido da data, sozinho, espera uns dias.
 */
export function WhatsAppConsentModal({userId}: {userId: string}) {
    const [pending, setPending] = useState<Pending | null>(null);
    const [birthDraft, setBirthDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        void Promise.all([supabase.rpc("should_ask_whatsapp_opt_in"), fetchMyBirthDate()]).then(([ask, birth]) => {
            const consent = !ask.error && ask.data === true;
            const birthDate = birth === null && (consent || !isSnoozed(userId));
            if (active && (consent || birthDate)) setPending({userId, consent, birthDate});
        });
        return () => { active = false; };
    }, [userId]);

    if (!pending || pending.userId !== userId) return null;
    const {consent, birthDate} = pending;

    function postpone() {
        if (!consent) try {
            localStorage.setItem(snoozeKey(userId), String(Date.now() + SNOOZE_DAYS * 86_400_000));
        } catch { /* sem armazenamento: o aviso volta na próxima visita */ }
        setPending(null);
    }

    async function confirm() {
        const iso = birthDate ? parseBirthDate(birthDraft) : null;
        // Com autorização pendente a data é opcional; sozinha, é o que está sendo pedido.
        if (birthDate && !iso && (birthDraft || !consent)) {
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
        <div className="client-reminder-overlay" role="presentation">
            <section className="client-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="whatsapp-consent-title">
                <header className="client-reminder-modal__header">
                    <img src="/logo-mirian.png?v=3" alt="" />
                    <div><strong>Mirian Silva</strong><span>Nail Design</span></div>
                    <button type="button" className="client-reminder-modal__close" aria-label="Fechar aviso" onClick={postpone}>×</button>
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
                    <button type="button" className="client-reminder-modal__action" disabled={saving} onClick={() => void confirm()}>{saving ? "Salvando..." : consent ? "Quero receber" : "Salvar"}</button>
                    <button type="button" className="client-reminder-modal__action" style={{marginLeft: 10, background: "transparent"}} disabled={saving} onClick={postpone}>Agora não</button>
                </div>
            </section>
        </div>
    );
}
