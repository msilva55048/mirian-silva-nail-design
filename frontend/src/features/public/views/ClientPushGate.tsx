import {useEffect, useState} from "react";
import {type ClientPushState, enableClientPush, getClientPushState} from "../../../lib/clientPush";

/** Estados em que a cliente ainda precisa fazer algo. Falha de verificação ou de configuração não tranca. */
const LOCKED: ClientPushState[] = ["inactive", "blocked", "ios-home-screen", "unsupported"];

const TEXT: Partial<Record<ClientPushState, string[]>> = {
    inactive: ["Para continuar, ative as notificações. É por elas que você recebe os avisos dos seus horários.", "Toque no botão abaixo e depois em Permitir."],
    blocked: ["As notificações estão bloqueadas neste aparelho.", "Abra os ajustes do celular ou do navegador, permita as notificações deste site e volte aqui."],
    "ios-home-screen": ["No iPhone, é preciso adicionar o site à Tela de Início. Abra o site no Safari.", "Toque em Compartilhar e depois em Adicionar à Tela de Início.", "Abra pelo ícone novo, entre na sua conta e toque em Ativar notificações."],
    unsupported: ["Este navegador não recebe notificações.", "Abra o site no Chrome (Android) ou no Safari (iPhone). Se precisar de ajuda, fale com a Mirian."],
};

/** Obrigatório: cobre a área da cliente até as notificações deste aparelho estarem ativas. */
export function ClientPushGate({userId, onActivated}: {userId: string; onActivated: () => void}) {
    const [result, setResult] = useState<{userId: string; state: ClientPushState} | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        const check = async () => {
            let state = await getClientPushState().catch((): ClientPushState => "error");
            // Permissão já dada: religa sozinho, sem pedir nada.
            if (state === "inactive" && Notification.permission === "granted") {
                state = await enableClientPush().then((): ClientPushState => "active", (): ClientPushState => "inactive");
                if (active && state === "active") onActivated();
            }
            if (active) setResult({userId, state});
        };
        void check();
        // Volta dos ajustes do celular: confere de novo.
        const recheck = () => { if (document.visibilityState === "visible") void check(); };
        document.addEventListener("visibilitychange", recheck);
        return () => { active = false; document.removeEventListener("visibilitychange", recheck); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId]);

    if (!result || result.userId !== userId || !LOCKED.includes(result.state)) return null;
    const {state} = result;

    async function activate() {
        setSaving(true);
        setError("");
        try {
            await enableClientPush();
            setResult({userId, state: "active"});
            onActivated();
        } catch (failure) {
            setResult({userId, state: await getClientPushState().catch((): ClientPushState => "error")});
            setError(failure instanceof Error ? failure.message : "Não foi possível ativar agora. Tente novamente.");
        }
        setSaving(false);
    }

    return (
        <div className="client-reminder-overlay" style={{zIndex: 29000}} role="presentation">
            <section className="client-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="push-gate-title">
                <header className="client-reminder-modal__header">
                    <img src="/logo-mirian.png?v=3" alt="" />
                    <div><strong>Mirian Silva</strong><span>Nail Designer</span></div>
                </header>
                <div className="client-reminder-modal__body">
                    <h1 id="push-gate-title">Ative as notificações</h1>
                    {TEXT[state]?.map((line) => <p key={line}>{line}</p>)}
                    {error && <p className="client-auth-message is-error">{error}</p>}
                    {state === "inactive" && <button type="button" className="client-reminder-modal__action" disabled={saving} onClick={() => void activate()}>{saving ? "Ativando..." : "Ativar notificações"}</button>}
                </div>
            </section>
        </div>
    );
}
