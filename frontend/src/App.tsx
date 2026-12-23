// Prepara a rolagem da área pública antes da primeira renderização.
import "./features/public/publicStartup";
// A ordem dos estilos define a prioridade: estes dois vêm antes do App.css.
import "./features/admin/waitingList.css";
import "./features/shared/ProfilePhoto.css";
import {lazy, Suspense} from "react";
import {loadAdminPanel, loadPublicSite} from "./screens";
import "./App.css";

// Cada pessoa baixa só a sua área: a cliente não carrega o painel ADM.
const AdminPanel = lazy(loadAdminPanel);
const PublicSite = lazy(loadPublicSite);

function App() {
    const normalizedPath = window.location.pathname.replace(/\/+$/, "");

    if (normalizedPath === "/admin") {
        return <Suspense><AdminPanel/></Suspense>;
    }

    return <Suspense><PublicSite/></Suspense>;
}

export default App;
