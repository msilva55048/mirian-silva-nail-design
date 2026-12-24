import {useEffect, useState} from "react";
import {fetchMyBirthDate, formatBirthDate, maskBirthDate, parseBirthDate, saveMyBirthDate} from "../birthDate";

/** Data de nascimento no perfil: a cliente preenche uma vez e depois fica travada. */
export function BirthDateProfileField() {
    const [birthDate, setBirthDate] = useState<string | null | undefined>(undefined);
    const [draft, setDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        void fetchMyBirthDate().then((value) => { if (active) setBirthDate(value); });
        return () => { active = false; };
    }, []);

    if (birthDate === undefined) return null;

    async function save() {
        const iso = parseBirthDate(draft);
        if (!iso) {
            setError("Digite a data completa, por exemplo 05/03/1970.");
            return;
        }
        setSaving(true);
        setError("");
        const saved = await saveMyBirthDate(iso);
        if (saved) setBirthDate(iso);
        else setError("Não foi possível salvar. Se a data já estiver cadastrada, fale com a Mirian.");
        setSaving(false);
    }

    if (birthDate) {
        return (
            <div>
                <span>Data de nascimento</span>
                <strong>{formatBirthDate(birthDate)}</strong>
                <small>Para corrigir, fale com a Mirian.</small>
            </div>
        );
    }

    return (
        <div className="client-push-settings">
            <strong>Data de nascimento</strong>
            <input type="text" inputMode="numeric" autoComplete="bday" placeholder="dd/mm/aaaa" aria-label="Data de nascimento" value={draft} onChange={(event) => { setDraft(maskBirthDate(event.target.value)); setError(""); }} style={{font: "inherit", padding: "10px 12px", borderRadius: 12, border: "1px solid #dca997", width: "100%", boxSizing: "border-box"}} />
            <span>Confira antes de salvar: depois, só a Mirian pode mudar.</span>
            {error && <p className="client-auth-message is-error">{error}</p>}
            <button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Salvando..." : "Salvar data"}</button>
        </div>
    );
}
