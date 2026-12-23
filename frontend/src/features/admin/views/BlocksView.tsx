import {formatEstablishmentDate, getMonthCellsForDate} from "../../../shared/calendar";
import {formatDateForInput} from "../../../shared/domain";
import {PersonalBlockTimePicker} from "../PersonalBlockTimePicker";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {formatAdminDate} from "../utils";

/** Bloqueio de horários. */
export function BlocksView({admin}: {admin: AdminPanelModel}) {
    const {
        adminBlocks, blockCalendarMonth, blockDate, blockError, cancelPersonalBlockEdit,
        confirmAndDeleteScheduleBlock, editingPersonalBlockId, isCreatingPersonalBlock, isDeletingScheduleBlock,
        isSavingPersonalBlock, openPersonalBlockEditor, personalBlockEnd, personalBlockReason,
        personalBlockStart, removePendingScheduleBlock, savePersonalScheduleBlock, scheduleBlockPendingDelete,
        selectBlockDate, setBlockCalendarMonth, setBlockError, setEditingPersonalBlockId,
        setIsCreatingPersonalBlock, setPersonalBlockEnd, setPersonalBlockReason, setPersonalBlockStart,
        setScheduleBlockPendingDelete,
    } = admin;

    return (
        <section className="admin-content-section">
            <section className="admin-block-manager admin-block-manager--bottom admin-block-manager--calendar">
                {isCreatingPersonalBlock ? (
                    <section className="admin-personal-block-page">
                        <h2>{editingPersonalBlockId ? "Editar bloqueio" : "Novo bloqueio personalizado"}</h2>
                        <p>Bloqueie um intervalo e informe a justificativa.</p>
                        <form className="admin-personal-block-form" onSubmit={(event) => void savePersonalScheduleBlock(event)}>
                            <div className="admin-personal-block-field">
                                <span>Data</span>
                                <div className="admin-manual-month-calendar">
                                    <div className="admin-manual-month-calendar__header">
                                        <button type="button" aria-label="Mês anterior" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                        <strong>{blockCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                        <button type="button" aria-label="Próximo mês" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                    </div>
                                    <div className="admin-manual-month-calendar__weekdays">{["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => <span key={day}>{day}</span>)}</div>
                                    <div className="admin-manual-month-calendar__grid">
                                        {getMonthCellsForDate(formatDateForInput(blockCalendarMonth)).map((date, index) => date ? (() => {
                                            const past = date < formatEstablishmentDate(new Date());
                                            const active = blockDate === date;
                                            return <button key={date} type="button" disabled={past} aria-pressed={active} className={active ? "is-selected" : past ? "is-past" : ""} onClick={() => selectBlockDate(date)}>{new Date(date + "T12:00:00").getDate()}</button>;
                                        })() : <span className="is-empty" key={"block-form-empty-" + index} />)}
                                    </div>
                                </div>
                                <strong className="admin-personal-block-selected-date">{formatAdminDate(blockDate)}</strong>
                            </div>
                            <div className="admin-personal-block-field"><PersonalBlockTimePicker label="Horário inicial" value={personalBlockStart} onChange={setPersonalBlockStart} disabled={isSavingPersonalBlock} /></div>
                            <div className="admin-personal-block-field"><PersonalBlockTimePicker label="Horário final" value={personalBlockEnd} onChange={setPersonalBlockEnd} disabled={isSavingPersonalBlock} /></div>
                            <label className="admin-personal-block-field"><span>Justificativa</span><textarea required minLength={1} maxLength={500} value={personalBlockReason} onChange={(event) => setPersonalBlockReason(event.target.value)} rows={4} placeholder="Ex.: compromisso pessoal" disabled={isSavingPersonalBlock} /></label>
                            {blockError && <p className="admin-block-error" role="alert">{blockError}</p>}
                            <div className="admin-personal-block-actions">
                                <button type="button" className="is-secondary" disabled={isSavingPersonalBlock} onClick={() => {
                                    if (editingPersonalBlockId) cancelPersonalBlockEdit();
                                    else {
                                        setIsCreatingPersonalBlock(false);
                                        setPersonalBlockStart("");
                                        setPersonalBlockEnd("");
                                        setPersonalBlockReason("");
                                        setBlockError("");
                                    }
                                }}>Cancelar</button>
                                <button type="submit" disabled={isSavingPersonalBlock}>{isSavingPersonalBlock ? "Salvando..." : editingPersonalBlockId ? "Salvar alterações" : "Criar bloqueio"}</button>
                            </div>
                        </form>
                    </section>
                ) : (
                    <>
                        <section className="admin-block-calendar-card">
                            <div className="admin-manual-month-calendar">
                                <div className="admin-manual-month-calendar__header">
                                    <button type="button" aria-label="Mês anterior" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                    <strong>{blockCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                    <button type="button" aria-label="Próximo mês" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                </div>
                                <div className="admin-manual-month-calendar__weekdays">{["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => <span key={day}>{day}</span>)}</div>
                                <div className="admin-manual-month-calendar__grid">
                                    {getMonthCellsForDate(formatDateForInput(blockCalendarMonth)).map((date, index) => date ? (() => {
                                        const past = date < formatEstablishmentDate(new Date());
                                        const active = blockDate === date;
                                        return <button key={date} type="button" disabled={past} aria-pressed={active} className={active ? "is-selected" : past ? "is-past" : ""} onClick={() => selectBlockDate(date)}>{new Date(date + "T12:00:00").getDate()}</button>;
                                    })() : <span className="is-empty" key={"block-calendar-empty-" + index} />)}
                                </div>
                            </div>
                            <strong className="admin-block-selected-date">{formatAdminDate(blockDate)}</strong>
                        </section>
                        <div className="admin-block-new-action"><button type="button" onClick={() => {
                            setEditingPersonalBlockId(null);
                            setPersonalBlockStart("");
                            setPersonalBlockEnd("");
                            setPersonalBlockReason("");
                            setBlockError("");
                            setIsCreatingPersonalBlock(true);
                        }}>＋ Novo bloqueio</button></div>
                        <section className="admin-block-day-list" aria-label={"Bloqueios em " + formatAdminDate(blockDate)}>
                            <h2>Bloqueios do dia</h2>
                            {blockError && <p className="admin-block-error" role="alert">{blockError}</p>}
                            {adminBlocks.filter((item) => item.block_date === blockDate).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time))).length ? adminBlocks.filter((item) => item.block_date === blockDate).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time))).map((block) => (
                                <article className="admin-block-day-card" key={block.id}>
                                    <div className="admin-block-day-card__details"><strong>{String(block.start_time).slice(0, 5)}–{String(block.end_time).slice(0, 5)}</strong><span>{block.reason || "Horário bloqueado"}</span></div>
                                    <div className="admin-block-day-card__actions">
                                        {block.is_personal_commitment && <button type="button" onClick={() => openPersonalBlockEditor(block)}>Editar</button>}
                                        {scheduleBlockPendingDelete?.id === block.id ? <div className="admin-block-inline-confirm" role="group" aria-label="Confirmar cancelamento do bloqueio"><span>Cancelar bloqueio?</span><button type="button" disabled={isDeletingScheduleBlock} onClick={() => setScheduleBlockPendingDelete(null)}>Voltar</button><button type="button" disabled={isDeletingScheduleBlock} onClick={() => void removePendingScheduleBlock()}>{isDeletingScheduleBlock ? "Cancelando..." : "Confirmar"}</button></div> : <button type="button" onClick={() => void confirmAndDeleteScheduleBlock(block)}>Cancelar bloqueio</button>}
                                    </div>
                                </article>
                            )) : <p className="admin-block-day-empty">Nenhum bloqueio nesta data.</p>}
                        </section>
                    </>
                )}
            </section>
        </section>
    );
}
