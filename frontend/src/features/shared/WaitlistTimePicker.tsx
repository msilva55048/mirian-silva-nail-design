import {getWaitlistTimeGroups} from "../../shared/waitlistTimes";

type Props = {date: string; today: string; value: string[]; onChange: (times: string[]) => void};

/** Horários em que a cliente pode ir, na semana escolhida. */
export function WaitlistTimePicker({date, today, value, onChange}: Props) {
    if (!date) return null;
    const toggle = (time: string) => onChange(value.includes(time) ? value.filter((item) => item !== time) : [...value, time].sort());
    return <div className="waitlist-times" role="group" aria-label="Horários possíveis">
        <strong>Em quais horários pode?</strong>
        <small>Marque todos que servem. O aviso só sai para esses horários.</small>
        {getWaitlistTimeGroups(date, today).map((group) => <div key={group.label}>
            <span>{group.label}</span>
            <div className="waitlist-times__options">{group.times.map((time) => <button type="button" key={time} aria-pressed={value.includes(time)} className={value.includes(time) ? "is-selected" : ""} onClick={() => toggle(time)}>{time}</button>)}</div>
        </div>)}
    </div>;
}
