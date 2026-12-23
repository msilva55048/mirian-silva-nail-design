// Adianta o download da área certa enquanto o restante do site carrega.
import {loadAdminPanel, loadPublicSite} from "./screens";

const isAdmin = window.location.pathname.replace(/\/+$/, "") === "/admin";
void (isAdmin ? loadAdminPanel() : loadPublicSite()).catch(() => undefined);
