import {useEffect, useRef, useState} from "react";

type ServiceOption = {id: number; name: string};

type Props = {
  services: ServiceOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  variant?: "default" | "minimal";
};

export function ServicePicker({services, value, onChange, placeholder = "Selecione o serviço", label, variant = "default"}: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = services.find((service) => String(service.id) === value);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return <div className={`service-picker${variant === "minimal" ? " service-picker--minimal" : ""}`} ref={ref}>
    {label && <span className="service-picker__label">{label}</span>}
    <button type="button" className="service-picker__trigger" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      <span>{selected?.name ?? placeholder}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <div className="service-picker__menu" role="listbox" aria-label={label ?? "Serviço"}>
      {services.map((service) => <button type="button" role="option" aria-selected={String(service.id) === value} className={String(service.id) === value ? "is-selected" : ""} key={service.id} onClick={() => { onChange(String(service.id)); setOpen(false); }}>{service.name}</button>)}
    </div>}
    <style>{`.service-picker{position:relative;display:grid;gap:7px;min-width:0}.service-picker__label{font-size:.84rem;font-weight:750;color:var(--color-primary-action)}.service-picker__trigger{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid var(--color-gold-border);border-radius:11px;padding:11px 12px;background:var(--gradient-primary-action);color:#fff;font:inherit;text-align:left;cursor:pointer}.service-picker__trigger span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.service-picker__menu{position:absolute;z-index:20;top:calc(100% + 5px);left:0;right:0;display:grid;gap:3px;padding:6px;border:1px solid var(--color-gold-border);border-radius:12px;background:#fff;box-shadow:0 12px 28px rgba(86,48,62,.16);max-height:260px;overflow:auto}.service-picker__menu button{border:1px solid var(--color-gold-border);border-radius:8px;padding:10px;background:#fff;color:var(--color-primary-action);font:inherit;text-align:left;cursor:pointer}.service-picker__menu button:hover,.service-picker__menu button:focus-visible{background:var(--gradient-primary-action-hover);color:#fff}.service-picker__menu button.is-selected{background:var(--gradient-primary-action);color:#fff;font-weight:800}.service-picker--minimal{gap:0}.service-picker--minimal .service-picker__trigger{min-height:40px;padding:8px 10px;border:1px solid #eadfe0;border-radius:9px;background:#fff;color:#51464a;font-size:.82rem;box-shadow:none}.service-picker--minimal .service-picker__menu{position:static;top:auto;left:auto;right:auto;z-index:auto;max-height:none;margin-top:6px;overflow:visible;border:1px solid #eadfe0;border-radius:9px;padding:5px;background:#fff;box-shadow:none}.service-picker--minimal .service-picker__menu button{min-height:36px;padding:8px 9px;border:1px solid #eadfe0;border-radius:7px;background:#fff;color:#66595e;font-size:.78rem}.service-picker--minimal .service-picker__menu button:hover,.service-picker--minimal .service-picker__menu button:focus-visible{background:#fbf7f5;color:#51464a}.service-picker--minimal .service-picker__menu button.is-selected{border-color:#d8c4ca;background:#f4eaed;color:#805663;font-weight:700}`}</style>
  </div>;
}

