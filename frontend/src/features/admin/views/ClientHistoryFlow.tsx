import {WhatsAppPhone} from "../WhatsAppPhone";
import {createPortal} from "react-dom";
import {type AdminPanelModel} from "../hooks/useAdminPanel";
import {formatAdminDate} from "../utils";

/** Histórico da cliente e registros da unha. */
export function ClientHistoryFlow({admin}: {admin: AdminPanelModel}) {
    const {
        appointmentConfirmation, canRestoreCancelledAppointment, clearCancelledAppointmentFromHistory,
        clearingCancelledAppointmentId, closeClientHistory, confirmClearCancelledAppointment, deleteNailRecord,
        deletingNailRecordId, getAdminAppointmentDisplayStatusLabel, getAppointmentStatusLabel,
        handleNailCameraSelection, isLoadingNailRecords, isSavingNailRecord, nailRecordError,
        nailRecordFilePreviews, nailRecordNotes, nailRecords, nailRecordSuccess,
        openAppointmentFromClientHistory, removeNailRecordFile, resetNailRecordForm, saveNailRecord,
        selectedClient, setAppointmentConfirmation, setAppointmentToRestore, setNailRecordError,
        setNailRecordNotes, setNailRecordSuccess, setShowNailRecordForm, showNailRecordForm,
    } = admin;

    return (
        selectedClient && document.getElementById(`admin-client-flow-${encodeURIComponent(selectedClient.key)}`) && createPortal(
            <div className="admin-modal-backdrop admin-client-flow-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget) closeClientHistory();}}>
                <section className="admin-client-history">
                    <button className="admin-modal__close" type="button" onClick={closeClientHistory}>×</button>
                    <h2>Histórico de {selectedClient.name}</h2>
                    <p><WhatsAppPhone phone={selectedClient.phone} /> • {selectedClient.email || "E-mail não informado"}</p>

                    <section className="admin-client-history__section">
                        <div className="admin-client-history__section-header">
                            <div>
                                <h3>Registros das unhas</h3>
                                <p>Fotos e observações ficam vinculadas ao perfil da cliente com data e hora do registro.</p>
                            </div>
                            <button
                                className="admin-nail-record__new-button"
                                type="button"
                                onClick={() => {
                                    setShowNailRecordForm((current) => !current);
                                    setNailRecordError("");
                                    setNailRecordSuccess("");
                                }}
                            >
                                {showNailRecordForm ? "Fechar registro" : "Registrar estado da unha"}
                            </button>
                        </div>

                        {showNailRecordForm && (
                            <div className="admin-nail-form">
                                <div className="admin-nail-form__camera-actions">
                                    <label className="admin-nail-form__file-button is-camera">
                                        📷 Abrir câmera
                                        <input
                                            type="file"
                                            accept="image/*"
                                            capture="environment"
                                            onChange={handleNailCameraSelection}
                                        />
                                    </label>

                                    <label className="admin-nail-form__file-button">
                                        Escolher da galeria
                                        <input
                                            type="file"
                                            accept="image/*"
                                            multiple
                                            onChange={handleNailCameraSelection}
                                        />
                                    </label>
                                </div>

                                <p className="admin-nail-form__hint">
                                    Você pode adicionar até 6 fotos por registro. No celular, “Abrir câmera” solicita a câmera traseira quando o navegador oferece suporte.
                                </p>

                                {nailRecordFilePreviews.length > 0 && (
                                    <div className="admin-nail-form__previews">
                                        {nailRecordFilePreviews.map((preview, index) => (
                                            <div className="admin-nail-form__preview" key={`${preview.file.name}-${preview.file.lastModified}-${index}`}>
                                                <img src={preview.url} alt={`Foto selecionada ${index + 1}`}/>
                                                <button
                                                    type="button"
                                                    aria-label={`Remover foto ${index + 1}`}
                                                    onClick={() => removeNailRecordFile(index)}
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <label>
                                    <strong>Observação sobre a unha</strong>
                                    <textarea
                                        value={nailRecordNotes}
                                        onChange={(event) => setNailRecordNotes(event.target.value)}
                                        placeholder="Ex.: pequena fissura no indicador direito, unha fragilizada, descolamento pré-existente..."
                                        maxLength={1500}
                                    />
                                </label>

                                {nailRecordError && (
                                    <p className="admin-nail-form__message is-error">{nailRecordError}</p>
                                )}

                                <div className="admin-nail-form__actions">
                                    <button
                                        className="save"
                                        type="button"
                                        disabled={isSavingNailRecord}
                                        onClick={() => void saveNailRecord()}
                                    >
                                        {isSavingNailRecord ? "Salvando registro..." : "Salvar registro"}
                                    </button>
                                    <button
                                        className="cancel"
                                        type="button"
                                        disabled={isSavingNailRecord}
                                        onClick={resetNailRecordForm}
                                    >
                                        Cancelar
                                    </button>
                                </div>
                            </div>
                        )}

                        {nailRecordSuccess && (
                            <p className="admin-nail-form__message is-success">{nailRecordSuccess}</p>
                        )}

                        {isLoadingNailRecords ? (
                            <div className="admin-nail-records__loading">Carregando registros das unhas...</div>
                        ) : nailRecords.length ? (
                            <div className="admin-nail-records">
                                {nailRecords.map((record) => (
                                    <article className="admin-nail-record" key={record.id}>
                                        <div className="admin-nail-record__top">
                                            <strong>Registro fotográfico</strong>
                                            <div className="admin-nail-record__top-actions">
                                                <span>
                                                    {new Date(record.created_at).toLocaleString("pt-BR", {
                                                        day: "2-digit",
                                                        month: "2-digit",
                                                        year: "numeric",
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                    })}
                                                </span>
                                                <button
                                                    type="button"
                                                    className="admin-nail-record__delete"
                                                    disabled={deletingNailRecordId === record.id}
                                                    onClick={() => void deleteNailRecord(record)}
                                                >
                                                    {deletingNailRecordId === record.id ? "Excluindo..." : "Excluir"}
                                                </button>
                                            </div>
                                        </div>

                                        <p className="admin-nail-record__notes">
                                            {record.notes || "Sem observação informada."}
                                        </p>

                                        {record.photos.length > 0 && (
                                            <div className="admin-nail-record__photos">
                                                {record.photos.map((photo, index) =>
                                                    photo.signedUrl ? (
                                                        <a
                                                            key={photo.id}
                                                            href={photo.signedUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="Abrir foto em tamanho maior"
                                                        >
                                                            <img
                                                                src={photo.signedUrl}
                                                                alt={`Registro da unha ${index + 1}`}
                                                            />
                                                        </a>
                                                    ) : null,
                                                )}
                                            </div>
                                        )}
                                    </article>
                                ))}
                            </div>
                        ) : (
                            <div className="admin-nail-records__empty">
                                Nenhum registro da unha salvo para esta cliente.
                            </div>
                        )}
                    </section>

                    <section className="admin-client-history__section">
                        <div className="admin-client-history__section-header">
                            <div>
                                <h3>Histórico de atendimentos</h3>
                                <p>Agendamentos registrados para esta cliente.</p>
                            </div>
                        </div>

                        <div className="admin-client-history__list">
                            {selectedClient.appointments.map((appointment) => {
                                const canClearCancelled =
                                    appointment.status === "cancelled";
                                const canEditAppointment =
                                    appointment.status === "confirmed" ||
                                    appointment.status === "pending";
                                const isScheduledStatus =
                                    appointment.status === "pending" ||
                                    appointment.status === "confirmed";
                                const isCompletedStatus =
                                    appointment.status === "completed";

                                const isClearing =
                                    clearingCancelledAppointmentId ===
                                    appointment.id;

                                const isInteractive =
                                    canClearCancelled ||
                                    canEditAppointment;

                                return (
                                    <article
        key={appointment.id}
        id={`admin-appointment-card-${appointment.id}`}
                                        className={[
                                            canClearCancelled
                                                ? "is-cancelled-cleanable"
                                                : "",
                                            canEditAppointment
                                                ? "is-confirmed-deletable"
                                                : "",
                                            isScheduledStatus
                                                ? "is-scheduled-status"
                                                : "",
                                            isCompletedStatus
                                                ? "is-completed-status"
                                                : "",
                                            isClearing
                                                ? "is-clearing"
                                                : "",
                                        ]
                                            .filter(Boolean)
                                            .join(" ")}
                                        role={
                                            isInteractive
                                                ? "button"
                                                : undefined
                                        }
                                        tabIndex={
                                            isInteractive
                                                ? 0
                                                : undefined
                                        }
                                        onClick={() => {
                                            if (canClearCancelled) {
                                                void clearCancelledAppointmentFromHistory(
                                                    appointment,
                                                );
                                                return;
                                            }

                                            if (canEditAppointment) {
                                                openAppointmentFromClientHistory(
                                                    appointment,
                                                );
                                            }
                                        }}
                                        onKeyDown={(event) => {
                                            if (
                                                !isInteractive ||
                                                (event.key !== "Enter" &&
                                                    event.key !== " ")
                                            ) {
                                                return;
                                            }

                                            event.preventDefault();

                                            if (canClearCancelled) {
                                                void clearCancelledAppointmentFromHistory(
                                                    appointment,
                                                );
                                                return;
                                            }

                                            if (canEditAppointment) {
                                                openAppointmentFromClientHistory(
                                                    appointment,
                                                );
                                            }
                                        }}
                                    >
                                        <div>
                                            <strong>
                                                {
                                                    appointment.service_name
                                                }
                                            </strong>
                                            <span>
                                                {formatAdminDate(
                                                    appointment.appointment_date,
                                                )}{" "}
                                                às{" "}
                                                {String(
                                                    appointment.start_time,
                                                ).slice(0, 5)}
                                            </span>
                                        </div>

                                        {canClearCancelled ? (
                                            <div className="admin-client-history__cancelled-action">
                                                <strong>
                                                    {isClearing ? "Limpando..." : "Cancelado"}
                                                </strong>
                                                {canRestoreCancelledAppointment(appointment) && (
                                                    <button
                                                        type="button"
                                                        className="admin-restore-completed-button admin-client-history__compact-action admin-client-history__restore-button"
                                                        disabled={isClearing}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            setAppointmentToRestore(appointment);
                                                        }}
                                                    >
                                                        Restaurar como realizado
                                                    </button>
                                                )}
                                                <button type="button" className="admin-client-history__compact-action admin-client-history__clear-button" disabled={isClearing} onClick={(event) => { event.stopPropagation(); void clearCancelledAppointmentFromHistory(appointment); }}>
                                                    Toque para limpar
                                                </button>
                                            </div>
                                        ) : canEditAppointment ? (
                                            <div className="admin-client-history__confirmed-action">
                                                <strong>
                                                    {getAdminAppointmentDisplayStatusLabel(appointment)}
                                                </strong>
                                                <button className="admin-client-history__compact-action admin-client-history__edit-button" type="button" onClick={(event) => { event.stopPropagation(); openAppointmentFromClientHistory(appointment); }}>
                                                    Editar agendamento
                                                </button>
                                            </div>
                                        ) : (
                                            <span>
                                                {getAppointmentStatusLabel(
                                                    appointment.status,
                                                )}
                                            </span>
                                        )}
                                        {appointmentConfirmation?.appointment.id === appointment.id && appointmentConfirmation.kind === "clear-cancelled" && <div className="admin-appointment-confirmation" role="alertdialog" aria-label="Confirmar exclusão do agendamento cancelado" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}><p>Remover do histórico o agendamento cancelado de {formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)}?</p><div><button type="button" disabled={isClearing} onClick={() => setAppointmentConfirmation(null)}>Voltar</button><button type="button" disabled={isClearing} onClick={() => void confirmClearCancelledAppointment(appointment)}>{isClearing ? "Excluindo..." : "Excluir do histórico"}</button></div></div>}
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                </section>
            </div>,
            document.getElementById(`admin-client-flow-${encodeURIComponent(selectedClient.key)}`)!,
        )
    );
}
