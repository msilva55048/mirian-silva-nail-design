import {useCallback, useEffect, useMemo, useState} from "react";
import {supabase} from "../../lib/supabase";
import {formatDateForInput} from "../../shared/domain";
import type {ClientProfile} from "./types";
import {ServicePicker} from "../shared/ServicePicker";
import {WaitlistTimePicker} from "../shared/WaitlistTimePicker";
import {formatWaitlistTimes, getWaitlistWeekDates, keepWaitlistTimes} from "../../shared/waitlistTimes";
import {SelectedClientCard} from "./SelectedClientCard";
import {isClientBookingDateBlocked} from "../public/bookingDateRules";

type Service = {id: number; name: string; duration_minutes: number; price_cents: number};
type Request = {id: string; client_id: string; service_name_snapshot: string; selected_date: string; week_start?: string; week_end?: string; source: string; status: string; preferred_times?: string[] | null};
type Match = {request_id: string; slot_date: string; slot_time: string};
type SelectedClient = {id: string; name: string; phone: string; email?: string | null};
type Props = {profiles: ClientProfile[]; services: Service[]; onBook: (client: ClientProfile, service: string, date: string, time: string) => Promise<string | void>; onGetAvailableTimes: (client: ClientProfile, service: string, date: string) => Promise<string[]>};

export function SharedWaitlist({profiles, services, onBook, onGetAvailableTimes}: Props) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [selectedClient, setSelectedClient] = useState<SelectedClient | null>(null);
  const [clientQuery, setClientQuery] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedTimes, setSelectedTimes] = useState<string[]>([]);
  const [timesRequestId, setTimesRequestId] = useState<string | null>(null);
  const [draftTimes, setDraftTimes] = useState<string[]>([]);
  const [savingTimes, setSavingTimes] = useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [busyCancelId, setBusyCancelId] = useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [activeInviteId, setActiveInviteId] = useState<string | null>(null);
  const [inviteDate, setInviteDate] = useState("");
  const [inviteMonth, setInviteMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [inviteTimes, setInviteTimes] = useState<string[]>([]);
  const [inviteTime, setInviteTime] = useState("");
  const [loadingInviteTimes, setLoadingInviteTimes] = useState(false);

  const load = useCallback(async () => {
    const {data, error: loadError} = await supabase.rpc("admin_list_waitlist_requests", {p_include_history: false});
    if (loadError) setError("Não foi possível carregar a lista de espera.");
    else { setRequests((data ?? []) as Request[]); setError(""); }
    const {data: found, error: matchError} = await supabase.rpc("admin_list_waitlist_matches");
    setMatches(matchError ? [] : (found ?? []) as Match[]);
  }, []);

  useEffect(() => {
    // load() só muda o estado depois da resposta do banco, não durante o efeito.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // A tabela não é lida direto pelo navegador, então o aviso em tempo real não chega: relê de tempos em tempos.
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Agendamento criado, trocado ou cancelado muda as vagas que casam com a lista.
  useEffect(() => {
    const channel = supabase.channel("shared-waitlist-agenda").on("postgres_changes", {event: "*", schema: "public", table: "appointments"}, () => void load()).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const byId = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile])), [profiles]);
  const clientMatches = useMemo(() => {
    const query = clientQuery.trim().toLocaleLowerCase("pt-BR");
    const digits = clientQuery.replace(/\D/g, "");
    if (!query) return [];
    return profiles.filter((profile) => profile.full_name.toLocaleLowerCase("pt-BR").includes(query) || (Boolean(digits) && profile.phone.replace(/\D/g, "").includes(digits))).slice(0, 8);
  }, [clientQuery, profiles]);
  const activeRequests = requests.filter((request) => request.status === "active");
  const today = formatDateForInput(new Date());
  const selectedWeek = getWaitlistWeekDates(selectedDate);
  const days = Array.from({length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()}, (_, index) => formatDateForInput(new Date(month.getFullYear(), month.getMonth(), index + 1)));

  function selectClient(profile: ClientProfile) {
    setSelectedClient({id: profile.id, name: profile.full_name, phone: profile.phone, email: profile.email});
    setClientQuery(profile.full_name);
    setError("");
  }

  function clearForm() {
    setSelectedClient(null);
    setClientQuery("");
    setServiceId("");
    setSelectedDate("");
    setSelectedTimes([]);
    setError("");
  }

  async function create() {
    if (!selectedClient?.id || !serviceId || !selectedDate || !selectedTimes.length) { setError("Selecione a cliente, o serviço, a semana e os horários."); return; }
    setSaving(true);
    setError("");
    const {error: saveError} = await supabase.rpc("admin_create_waitlist_request", {p_client_id: selectedClient.id, p_service_id: Number(serviceId), p_selected_date: selectedDate, p_preferred_times: selectedTimes});
    if (saveError) setError(saveError.code === "23505" ? "Esta cliente já está na lista para esse serviço nesta semana." : saveError.code === "22023" ? saveError.message : "Não foi possível adicionar à lista de espera.");
    else { clearForm(); setShowCreateForm(false); await load(); }
    setSaving(false);
  }

  async function saveTimes(request: Request) {
    setSavingTimes(true);
    const {error: timesError} = await supabase.rpc("admin_set_waitlist_times", {p_request_id: request.id, p_preferred_times: draftTimes});
    if (timesError) setError("Não foi possível salvar os horários.");
    else { setTimesRequestId(null); await load(); }
    setSavingTimes(false);
  }

  async function cancel(id: string) {
    setBusyCancelId(id);
    const {error: cancelError} = await supabase.rpc("admin_cancel_waitlist_request", {p_request_id: id});
    if (cancelError) setError("Não foi possível remover a solicitação da lista.");
    else { setPendingCancelId(null); await load(); }
    setBusyCancelId(null);
  }

  async function openInvite(request: Request, profile: ClientProfile | undefined, slot?: Match) {
    if (!profile) return;
    setActiveInviteId(request.id);
    const chosenDate = slot?.slot_date ?? request.selected_date;
    setInviteDate(chosenDate);
    const date = new Date(`${chosenDate}T12:00:00`);
    setInviteMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setInviteTime("");
    setError("");
    setLoadingInviteTimes(true);
    const times = await onGetAvailableTimes(profile, request.service_name_snapshot, chosenDate);
    setInviteTimes(times);
    const slotTime = slot?.slot_time.slice(0, 5);
    if (slotTime && times.includes(slotTime)) setInviteTime(slotTime);
    setLoadingInviteTimes(false);
  }

  async function changeInviteDate(request: Request, profile: ClientProfile | undefined, date: string) {
    if (!profile) return;
    setInviteDate(date);
    setInviteTime("");
    setLoadingInviteTimes(true);
    setInviteTimes(await onGetAvailableTimes(profile, request.service_name_snapshot, date));
    setLoadingInviteTimes(false);
  }

  async function confirmInvite(request: Request, profile: ClientProfile | undefined) {
    if (!profile || !inviteDate || !inviteTime) return;
    setBusyInviteId(request.id);
    setError("");
    const result = await onBook(profile, request.service_name_snapshot, inviteDate, inviteTime);
    if (result) {
      setError(result);
      setBusyInviteId(null);
      return;
    }
    const {error: cancelError} = await supabase.rpc("admin_cancel_waitlist_request", {p_request_id: request.id});
    // P0002: o próprio agendamento já retirou o pedido da lista.
    if (cancelError && cancelError.code !== "P0002") setError("O agendamento foi criado, mas não foi possível retirar a solicitação da lista.");
    else { setActiveInviteId(null); await load(); }
    setBusyInviteId(null);
  }

  function formatSlot(slot: Match) {
    const day = new Date(`${slot.slot_date}T12:00:00`).toLocaleDateString("pt-BR", {weekday: "short", day: "2-digit", month: "2-digit"});
    return `${day} às ${slot.slot_time.slice(0, 5)}`;
  }

  function formatWeek(date: string) {
    const week = getWaitlistWeekDates(date);
    const format = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"});
    return `Semana de ${format(week[0])} a ${format(week[6])}`;
  }

  function formatRequestDate(date: string) {
    return new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", {weekday: "long", day: "2-digit", month: "2-digit", year: "numeric"});
  }

  return <div className="admin-waiting-list admin-waiting-list--redesigned">
      <div className="admin-waiting-list__toolbar">
      <div><h3>Lista de espera</h3><p>Gerencie as preferências e agende clientes quando surgir um horário.</p></div>
      <button type="button" className="admin-waiting-list__add-button" aria-expanded={showCreateForm} onClick={() => { setShowCreateForm((visible) => !visible); setError(""); }}>
        {showCreateForm ? "× Fechar" : "+ Adicionar à lista"}
      </button>
    </div>

    {showCreateForm && <section className="admin-waiting-list__form-card" aria-label="Adicionar cliente à lista de espera">
      <div className="admin-waiting-list__form-heading"><h4>Adicionar à lista de espera</h4><p>Escolha a cliente, o serviço, a semana e os horários em que ela pode.</p></div>
      <div className="admin-waiting-list__form-grid">
        <div className="admin-waiting-list__client-field">
          {!selectedClient ? <div className="admin-client-picker"><label htmlFor="shared-waitlist-client-input">Cliente</label><input id="shared-waitlist-client-input" value={clientQuery} placeholder="Buscar nome ou telefone" onChange={(event) => { setClientQuery(event.target.value); setSelectedClient(null); }} />{clientMatches.length > 0 && <div className="admin-client-picker__results" role="listbox">{clientMatches.map((profile) => <button type="button" role="option" key={profile.id} onPointerDown={(event) => {event.preventDefault(); selectClient(profile);}} onClick={() => selectClient(profile)}><span className="admin-client-picker__avatar">{profile.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><span><strong>{profile.full_name}</strong><small>{profile.phone}{profile.email ? ` • ${profile.email}` : ""}</small></span></button>)}</div>}</div> : <SelectedClientCard name={selectedClient.name} phone={selectedClient.phone} email={selectedClient.email} onChange={() => {setSelectedClient(null); setClientQuery("");}} />}
        </div>
        <div className="admin-waiting-list__service-field"><ServicePicker variant="minimal" label="Serviço desejado" services={services} value={serviceId} onChange={setServiceId} /></div>
      </div>
      <div className="admin-waiting-list__calendar-card">
        <div className="admin-waiting-list__calendar-heading"><strong>Semana desejada</strong><span>{selectedDate ? formatWeek(selectedDate) : "Toque em um dia da semana"}</span></div>
        <div className="admin-manual-month-calendar admin-month-calendar--same-size"><div className="admin-manual-month-calendar__header"><button type="button" aria-label="Mês anterior" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button><strong>{month.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong><button type="button" aria-label="Próximo mês" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button></div><div className="admin-manual-month-calendar__weekdays">{["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => <span key={day}>{day}</span>)}</div><div className="admin-manual-month-calendar__grid">{Array.from({length: month.getDay()}, (_, index) => <span className="is-empty" key={`empty-${index}`} />)}{days.map((date) => { const isClosed = isClientBookingDateBlocked(date); const isPast = date < today; const isSelected = selectedDate === date; const isWeek = selectedWeek.includes(date); return <button type="button" key={date} disabled={isPast || isClosed} aria-pressed={isSelected} className={[isSelected ? "is-selected" : "", isWeek && !isPast && !isClosed ? "is-week" : "", isPast ? "is-past" : "", isClosed ? "is-blocked" : ""].filter(Boolean).join(" ")} onClick={() => {setSelectedDate(date); setSelectedTimes((times) => keepWaitlistTimes(times, date, today)); setError("");}}>{new Date(`${date}T12:00:00`).getDate()}</button>; })}</div></div>
      </div>
      <WaitlistTimePicker date={selectedDate} today={today} value={selectedTimes} onChange={(times) => {setSelectedTimes(times); setError("");}} />
      {error && <p className="admin-waiting-list__error" role="alert">{error}</p>}
      <div className="admin-waiting-list__form-actions"><button type="button" disabled={saving} onClick={() => {clearForm(); setShowCreateForm(false);}}>Cancelar</button><button type="button" disabled={saving || !selectedClient || !serviceId || !selectedDate || !selectedTimes.length} onClick={() => void create()}>{saving ? "Salvando..." : "Adicionar à lista"}</button></div>
    </section>}

    <section className="admin-waiting-list__requests">
      <div className="admin-waiting-list__requests-header"><h4>Solicitações</h4><span>{activeRequests.length} aguardando</span></div>
      {error && !showCreateForm && <p className="admin-waiting-list__error" role="alert">{error}</p>}
      {activeRequests.length === 0 ? <p className="admin-waiting-list__empty">Nenhuma cliente aguardando no momento.</p> : <div className="admin-waiting-list__entries">
        {activeRequests.map((request) => {
          const profile = byId.get(request.client_id);
          const slots = matches.filter((match) => match.request_id === request.id);
          return <article className="admin-waiting-list__request" key={request.id}>
            <div className="admin-waiting-list__request-heading"><h5>{profile?.full_name ?? "Cliente"}</h5><span className="admin-waiting-list__status">Aguardando</span></div>
            <strong className="admin-waiting-list__service">{request.service_name_snapshot}</strong>
            <div className="admin-waiting-list__preferences"><span>{formatWeek(request.selected_date)}</span><span>{request.preferred_times?.length ? `Pode às ${formatWaitlistTimes(request.preferred_times)}` : "Horário não informado"}</span></div>
            {timesRequestId === request.id ? <div className="admin-waiting-list__invite-flow">
              <WaitlistTimePicker date={request.selected_date} today={today} value={draftTimes} onChange={setDraftTimes} />
              <div className="admin-waiting-list__invite-actions"><button type="button" disabled={savingTimes} onClick={() => setTimesRequestId(null)}>Cancelar</button><button type="button" disabled={savingTimes || !draftTimes.length} onClick={() => void saveTimes(request)}>{savingTimes ? "Salvando..." : "Salvar horários"}</button></div>
            </div> : profile && activeInviteId !== request.id && <div className="admin-waiting-list__invite-times admin-waiting-list__matches">
              {request.preferred_times?.length ? <><strong>Vagas no horário dela</strong>{slots.length ? slots.map((slot) => <button type="button" key={`${slot.slot_date}-${slot.slot_time}`} onClick={() => void openInvite(request, profile, slot)}>{formatSlot(slot)}</button>) : <span>Nenhuma por enquanto.</span>}</> : <span>Informe os horários para receber avisos desta cliente.</span>}
              <button type="button" className="admin-waiting-list__edit-times" onClick={() => {setDraftTimes(keepWaitlistTimes((request.preferred_times ?? []).map((time) => time.slice(0, 5)), request.selected_date, today)); setTimesRequestId(request.id);}}>{request.preferred_times?.length ? "Mudar horários" : "Informar horários"}</button>
            </div>}
            {activeInviteId === request.id && profile && <div className="admin-waiting-list__invite-flow">
              <div className="admin-waiting-list__calendar-heading"><strong>Escolha o dia</strong><span>{inviteDate ? formatRequestDate(inviteDate) : "Selecione uma data"}</span></div>
              <div className="admin-manual-month-calendar admin-month-calendar--same-size"><div className="admin-manual-month-calendar__header"><button type="button" aria-label="Mês anterior" onClick={() => setInviteMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))}>‹</button><strong>{inviteMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong><button type="button" aria-label="Próximo mês" onClick={() => setInviteMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))}>›</button></div><div className="admin-manual-month-calendar__weekdays">{["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => <span key={day}>{day}</span>)}</div><div className="admin-manual-month-calendar__grid">{Array.from({length: inviteMonth.getDay()}, (_, index) => <span className="is-empty" key={`invite-empty-${index}`} />)}{Array.from({length: new Date(inviteMonth.getFullYear(), inviteMonth.getMonth() + 1, 0).getDate()}, (_, index) => { const date = formatDateForInput(new Date(inviteMonth.getFullYear(), inviteMonth.getMonth(), index + 1)); const isPast = date < today; const isClosed = isClientBookingDateBlocked(date); const isSelected = inviteDate === date; return <button type="button" key={date} disabled={isPast || isClosed} aria-pressed={isSelected} className={[isSelected ? "is-selected" : "", isPast ? "is-past" : "", isClosed ? "is-blocked" : ""].filter(Boolean).join(" ")} onClick={() => void changeInviteDate(request, profile, date)}>{index + 1}</button>; })}</div></div>
              <div className="admin-waiting-list__invite-times"><strong>Horários disponíveis</strong>{loadingInviteTimes ? <span>Buscando horários...</span> : inviteTimes.length ? inviteTimes.map((time) => <button type="button" key={time} className={inviteTime === time ? "is-selected" : ""} onClick={() => setInviteTime(time)}>{time}</button>) : <span>Não há horários disponíveis nessa data.</span>}</div>
              <div className="admin-waiting-list__invite-actions"><button type="button" disabled={busyInviteId === request.id} onClick={() => setActiveInviteId(null)}>Cancelar</button><button type="button" disabled={busyInviteId === request.id || !inviteTime || !inviteDate} onClick={() => void confirmInvite(request, profile)}>{busyInviteId === request.id ? "Agendando..." : "Confirmar agendamento"}</button></div>
            </div>}
            {pendingCancelId === request.id ? <div className="admin-waiting-list__confirm"><p>Remover esta solicitação da lista de espera?</p><div><button type="button" disabled={busyCancelId === request.id} onClick={() => setPendingCancelId(null)}>Cancelar</button><button type="button" disabled={busyCancelId === request.id} onClick={() => void cancel(request.id)}>{busyCancelId === request.id ? "Removendo..." : "Confirmar remoção"}</button></div></div> : <div className="admin-waiting-list__request-actions"><button type="button" disabled={busyInviteId === request.id} onClick={() => activeInviteId === request.id ? setActiveInviteId(null) : void openInvite(request, profile)}>{activeInviteId === request.id ? "Fechar agendamento" : "Agendar"}</button><button type="button" onClick={() => setPendingCancelId(request.id)}>Remover</button></div>}
          </article>;
        })}
      </div>}
    </section>
  </div>;
}
