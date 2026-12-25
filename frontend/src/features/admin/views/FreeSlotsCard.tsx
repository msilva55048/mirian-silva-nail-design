import {useEffect, useState} from "react";
import {supabase} from "../../../lib/supabase";
import {formatDateForInput} from "../../../shared/domain";

type Slot = {slot_date: string; slot_time: string};

/** Horários livres de hoje até sábado. Tocar em um abre o agendamento com ele preenchido. */
export function FreeSlotsCard({onPick}: {onPick: (time: string, date: string) => void}) {
    const [slots, setSlots] = useState<Slot[] | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let active = true;
        const load = () => supabase.rpc("admin_list_free_slots").then(({data, error: loadError}) => {
            if (!active) return;
            setError(Boolean(loadError));
            if (!loadError) setSlots((data ?? []) as Slot[]);
        });
        void load();
        const channel = supabase.channel("admin-free-slots");
        for (const table of ["appointments", "schedule_blocks", "schedule_time_overrides"]) channel.on("postgres_changes", {event: "*", schema: "public", table}, () => void load());
        channel.subscribe();
        return () => { active = false; void supabase.removeChannel(channel); };
    }, []);

    if (error) return <p role="alert">Não foi possível carregar os horários livres.</p>;
    if (!slots) return <p>Carregando horários...</p>;
    const today = formatDateForInput(new Date());
    const days = [...new Set([today, ...slots.map((slot) => slot.slot_date)])].sort();
    return <>{days.map((day) => {
        const times = slots.filter((slot) => slot.slot_date === day);
        const label = new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", {weekday: "long", day: "2-digit", month: "2-digit"});
        return <div className="notification-card__notice" key={day}>
            <strong>{day === today ? "Hoje" : label}</strong>
            {times.length ? <div className="free-slots">{times.map((slot) => <button type="button" key={slot.slot_time} onClick={() => onPick(slot.slot_time.slice(0, 5), day)}>{slot.slot_time.slice(0, 5)}</button>)}</div> : <small>Nenhum horário livre.</small>}
        </div>;
    })}</>;
}
