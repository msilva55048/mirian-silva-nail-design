import {useEffect, useRef, useState} from "react";

type Props = {
    label: string;
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
};

export function PersonalBlockTimePicker({label, value, onChange, disabled = false}: Props) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        const closeOnOutsideClick = (event: PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setOpen(false);
                trigger.current?.focus();
            }
        };
        document.addEventListener("pointerdown", closeOnOutsideClick);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [open]);

    const formattedDraft = draft.length > 2
        ? `${draft.slice(0, 2)}:${draft.slice(2)}`
        : draft;

    function appendDigit(digit: string) {
        setDraft((current) => current.length < 4 ? `${current}${digit}` : current);
    }

    function applyTime() {
        if (draft.length !== 4) return;
        const hour = Number(draft.slice(0, 2));
        const minute = Number(draft.slice(2, 4));
        if (hour > 23 || minute > 59) return;
        onChange(`${draft.slice(0, 2)}:${draft.slice(2, 4)}`);
        setOpen(false);
        trigger.current?.focus();
    }

    return (
        <div className="personal-block-time-picker" ref={root}>
            <span className="personal-block-time-picker__label">{label}</span>
            <button
                ref={trigger}
                className="personal-block-time-picker__trigger"
                type="button"
                aria-label={`${label}: ${value || "selecione o horário"}`}
                aria-expanded={open}
                aria-haspopup="dialog"
                disabled={disabled}
                onClick={() => {
                    setDraft("");
                    setOpen((current) => !current);
                }}
            >
                {value || "--:--"}
            </button>
            {open && (
                <div className="personal-block-time-picker__menu" role="dialog" aria-label={`Digitar horário de ${label.toLowerCase()}`}>
                    <strong className="personal-block-time-picker__prompt">Digite o horário</strong>
                    <output className="personal-block-time-picker__display" aria-live="polite">
                        {formattedDraft ? `${formattedDraft}${draft.length < 4 ? "▏" : ""}` : "HH:MM"}
                    </output>
                    <div className="personal-block-time-picker__keypad" aria-label="Teclado numérico">
                        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                            <button key={digit} type="button" onClick={() => appendDigit(digit)}>{digit}</button>
                        ))}
                        <button type="button" className="is-utility" onClick={() => setDraft("")}>Limpar</button>
                        <button type="button" onClick={() => appendDigit("0")}>0</button>
                        <button type="button" className="is-utility" aria-label="Apagar último dígito" onClick={() => setDraft((current) => current.slice(0, -1))}>⌫</button>
                    </div>
                    <button className="personal-block-time-picker__apply" type="button" disabled={draft.length !== 4 || Number(draft.slice(0, 2)) > 23 || Number(draft.slice(2, 4)) > 59} onClick={applyTime}>
                        Usar horário
                    </button>
                </div>
            )}
        </div>
    );
}
