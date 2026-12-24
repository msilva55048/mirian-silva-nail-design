import {useEffect, useState} from "react";
import {supabase} from "../../../lib/supabase";

const SNOOZE_DAYS = 7;
const snoozeKey = (userId: string) => `whatsapp-consent-snooze:${userId}`;

function isSnoozed(userId: string) {
    try {
        return Number(localStorage.getItem(snoozeKey(userId))) > Date.now();
    } catch {
        return false;
    }
}

/** Pede à cliente autorização para receber mensagens dos seus horários no WhatsApp. */
export function WhatsAppConsentModal({userId}: {userId: string}) {
    const [askingUserId, setAskingUserId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        if (isSnoozed(userId)) return;
        void supabase.rpc("should_ask_whatsapp_opt_in").then(({data, error: rpcError}) => {
            if (active && !rpcError && data === true) setAskingUserId(userId);
        });
        return () => { active = false; };
    }, [userId]);

    if (askingUserId !== userId) return null;

    function postpone() {
        try {
            localStorage.setItem(snoozeKey(userId), String(Date.now() + SNOOZE_DAYS * 86_400_000));
        } catch { /* sem armazenamento: o aviso volta na próxima visita */ }
        setAskingUserId(null);
    }

    async function accept() {
        setSaving(true);
        setError("");
        const {data, error: rpcError} = await supabase.rpc("accept_whatsapp_reminders");
        setSaving(false);
        if (rpcError || data !== true) {
            setError("Não foi possível salvar agora. Tente novamente.");
            return;
        }
        setAskingUserId(null);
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
                    <h1 id="whatsapp-consent-title">Seus horários pelo WhatsApp</h1>
                    <p>Quer receber no WhatsApp as confirmações e os avisos dos seus agendamentos?</p>
                    <p>Se quiser parar de receber, é só avisar a Mirian.</p>
                    {error && <p className="client-auth-message is-error">{error}</p>}
                    <button type="button" className="client-reminder-modal__action" disabled={saving} onClick={() => void accept()}>{saving ? "Salvando..." : "Quero receber"}</button>
                    <button type="button" className="client-reminder-modal__action" style={{marginLeft: 10, background: "transparent"}} disabled={saving} onClick={postpone}>Agora não</button>
                </div>
            </section>
        </div>
    );
}
