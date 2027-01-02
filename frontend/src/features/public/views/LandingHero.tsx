import {type PublicSiteModel} from "../hooks/usePublicSite";

/** Página inicial para quem não entrou. */
export function LandingHero({site}: {site: PublicSiteModel}) {
    const {
        openClientAuth, setAdminLoginError, setShowAdminLogin,
    } = site;

    return (
        <section className="hero" id="inicio">
            <div className="hero__overlay"/>

            <header className="navbar">
                <a className="brand" href="#inicio">
                    <span className="brand__symbol">
                        <img
                            src="/logo-mirian-topo.webp"
                            alt="Logo Mirian Silva Nail Designer"
                            style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                borderRadius: "50%",
                                display: "block",
                            }}
                        />
                    </span>
                    <span className="brand__text">
                        <strong>Mirian Silva</strong>
                        <small>Nail Designer</small>
                    </span>
                </a>

                <div className="navbar__access">
                <button className="navbar__button" type="button" onClick={() => {
                    setAdminLoginError("");
                    setShowAdminLogin(true);
                }}>
                    Login ADM
                </button>
                </div>
            </header>

            <div className="hero__content">
                <div className="hero__main-content">
                    <h1>Mirian Silva<span>Nail Designer</span></h1>
                    <p className="hero__tagline">Sua beleza merece um cuidado extraordinário.</p>

                    <div className="hero__actions">
                        <button className="button button--social button--entrar" type="button" onClick={() => openClientAuth("login")}>
                            Entrar / Cadastrar
                        </button>

                        <a
                            className="button button--social"
                            href="https://www.instagram.com/nails.mirian.silva/"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Instagram
                        </a>

                        <a
                            className="button button--social"
                            href="https://wa.me/5548998074518?text=Olá%2C%20Mirian!%20Gostaria%20de%20mais%20informações%20sobre%20os%20serviços."
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            WhatsApp
                        </a>
                    </div>
                </div>

                <div
                    className="hero__credit"
                    style={{
                        marginTop: "34px",
                        paddingTop: "18px",
                        textAlign: "center",
                        color: "#000000",
                        fontSize: "clamp(0.95rem, 3.2vw, 1.08rem)",
                        fontWeight: 700,
                        letterSpacing: "0.02em",
                        lineHeight: 1.3,
                    }}
                >
                    Desenvolvido por{" "}
                    <a
                        href="https://www.instagram.com/moises.048/"
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            color: "inherit",
                            textDecoration: "none",
                            fontWeight: "inherit",
                        }}
                    >
                        @moises.048
                    </a>
                </div>
            </div>

            <div className="hero__decoration hero__decoration--one"/>
            <div className="hero__decoration hero__decoration--two"/>
        </section>
    );
}
