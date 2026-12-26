/** Data dentro de uma unha amendoada: a marca visual dos horários da cliente. */
export function NailDate({date, className = ""}: {date: string; className?: string}) {
    const month = new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", {month: "long"});
    return (
        <span className={`nail-date ${className}`} aria-hidden="true">
            <b>{date.slice(8, 10)}</b>
            <span>{month}</span>
        </span>
    );
}
