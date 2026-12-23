import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Acesso da Mirian. */
export function AdminLoginModal({site}: {site: PublicSiteModel}) {
    const {
        adminLoginEmail, adminLoginError, adminLoginPassword, isSubmittingAdminLogin, setAdminLoginEmail,
        setAdminLoginPassword, setShowAdminLogin, showAdminLogin, submitAdminLogin,
    } = site;

    return (
        showAdminLogin && (
            <div className="client-modal-backdrop" onMouseDown={(event) => {
                if (event.target === event.currentTarget && !isSubmittingAdminLogin) setShowAdminLogin(false);
            }}>
                <section className="client-modal client-modal--auth" role="dialog" aria-modal="true" aria-labelledby="admin-login-modal-title">
                    <button className="client-modal__close" type="button" aria-label="Fechar login ADM" onClick={() => setShowAdminLogin(false)} disabled={isSubmittingAdminLogin}>×</button>
                    <span className="client-modal__eyebrow">Área administrativa</span>
                    <h2 id="admin-login-modal-title">Acesso da Mirian</h2>
                    <p>Entre com o e-mail e a senha cadastrados no painel.</p>
                    <form className="client-auth-form" onSubmit={(event) => void submitAdminLogin(event)}>
                        <label>
                            E-mail
                            <input type="email" autoComplete="username" value={adminLoginEmail} onChange={(event) => setAdminLoginEmail(event.target.value)} required />
                        </label>
                        <label>
                            Senha
                            <input type="password" autoComplete="current-password" value={adminLoginPassword} onChange={(event) => setAdminLoginPassword(event.target.value)} required />
                        </label>
                        {adminLoginError && <p className="client-auth-message is-error" role="alert">{adminLoginError}</p>}
                        <button className="client-auth-submit" type="submit" disabled={isSubmittingAdminLogin}>
                            {isSubmittingAdminLogin ? "Entrando..." : "Entrar no painel"}
                        </button>
                    </form>
                </section>
            </div>
        )
    );
}
