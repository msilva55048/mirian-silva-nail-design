import {useEffect, useRef, useState} from "react";

type Props = {
    label: string;
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
};

const hours = Array.from({length: 24}, (_, hour) => String(hour).padStart(2, "0"));
const minutes = Array.from({length: 60}, (_, minute) => String(minute).padStart(2, "0"));

export function PersonalBlockTimePicker({label, value, onChange, disabled = false}: Props) {
    const [open, setOpen] = useState(false);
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

    const selectedHour = value.slice(0, 2);
    const selectedMinute = value.slice(3, 5);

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
                onClick={() => setOpen((current) => !current)}
            >
                {value || "--:--"}
            </button>
            {open && (
                <div className="personal-block-time-picker__menu" role="dialog" aria-label={`Selecionar horário de ${label.toLowerCase()}`}>
                    <div className="personal-block-time-picker__column" role="group" aria-label="Horas">
                        <span>Hora</span>
                        <div className="personal-block-time-picker__options">
                            {hours.map((hour) => (
                                <button key={hour} type="button" aria-label={`${hour} horas`} aria-pressed={selectedHour === hour}
                                    onClick={() => onChange(`${hour}:${selectedMinute || "00"}`)}>{hour}</button>
                            ))}
                        </div>
                    </div>
                    <div className="personal-block-time-picker__column" role="group" aria-label="Minutos">
                        <span>Minuto</span>
                        <div className="personal-block-time-picker__options">
                            {minutes.map((minute) => (
                                <button key={minute} type="button" aria-label={`${minute} minutos`} aria-pressed={selectedMinute === minute}
                                    onClick={() => {
                                        onChange(`${selectedHour || "00"}:${minute}`);
                                        setOpen(false);
                                        trigger.current?.focus();
                                    }}>{minute}</button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
