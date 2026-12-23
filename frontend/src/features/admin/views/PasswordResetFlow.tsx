import {createPortal} from "react-dom";
import {type AdminPanelModel} from "../hooks/useAdminPanel";

/** Nova senha para a cliente. */
export function PasswordResetFlow({admin}: {admin: AdminPanelModel}) {
    const {
        isSavingPasswordReset, passwordResetAuthorized, passwordResetClient, passwordResetConfirmation,
        passwordResetError, passwordResetPassword, passwordResetVisible, saveClientPasswordReset,
        setPasswordResetAuthorized, setPasswordResetClient, setPasswordResetConfirmation,
        setPasswordResetPassword, setPasswordResetVisible,
    } = admin;

    return (
        passwordResetClient && document.getElementById(`admin-client-flow-${encodeURIComponent(`profile:${passwordResetClient.id}`)}`) && createPortal(
            <div className="admin-modal-backdrop admin-client-flow-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget && !isSavingPasswordReset) setPasswordResetClient(null);}}>
                <section className="admin-password-reset" role="dialog" aria-modal="true" aria-labelledby="admin-password-reset-title">
                    <div className="admin-modal__header"><div><h2 id="admin-password-reset-title">Redefinir senha</h2><p>Defina uma nova senha para a conta existente.</p></div><button className="admin-modal__close" type="button" disabled={isSavingPasswordReset} aria-label="Fechar" onClick={() => setPasswordResetClient(null)}>×</button></div>
                    <p><strong>Cliente:</strong> {passwordResetClient.full_name}</p>
                    <p><strong>E-mail:</strong> {passwordResetClient.email || "E-mail não informado"}</p>
                    <form onSubmit={(event) => void saveClientPasswordReset(event)}>
                        <label>Nova senha<input type={passwordResetVisible ? "text" : "password"} autoComplete="new-password" value={passwordResetPassword} onChange={(event) => setPasswordResetPassword(event.target.value)} required /></label>
                        <label>Confirmar nova senha<input type={passwordResetVisible ? "text" : "password"} autoComplete="new-password" value={passwordResetConfirmation} onChange={(event) => setPasswordResetConfirmation(event.target.value)} required /></label>
                        <button className="is-secondary" type="button" onClick={() => setPasswordResetVisible((visible) => !visible)}>{passwordResetVisible ? "Ocultar senha" : "Mostrar senha"}</button>
                        <label className="admin-password-reset__authorization"><input type="checkbox" checked={passwordResetAuthorized} onChange={(event) => setPasswordResetAuthorized(event.target.checked)} required /> Confirmo que a cliente solicitou ou autorizou esta redefinição.</label>
                        {passwordResetError && <p className="admin-password-reset__error" role="alert">{passwordResetError}</p>}
                        <div className="admin-password-reset__actions"><button type="submit" disabled={isSavingPasswordReset || !passwordResetAuthorized}>{isSavingPasswordReset ? "Salvando..." : "Salvar nova senha"}</button><button type="button" className="is-secondary" disabled={isSavingPasswordReset} onClick={() => setPasswordResetClient(null)}>Cancelar</button></div>
                    </form>
                </section>
            </div>,
            document.getElementById(`admin-client-flow-${encodeURIComponent(`profile:${passwordResetClient.id}`)}`)!,
        )
    );
}
