// Prepara a rolagem da área pública antes da primeira renderização.
import "./features/public/publicStartup";
// A ordem dos estilos define a prioridade: estes dois vêm antes do App.css.
import "./features/admin/waitingList.css";
import "./features/shared/ProfilePhoto.css";
import {AdminPanel} from "./features/admin/AdminPanel";
import {PublicSite} from "./features/public/PublicSite";
import "./App.css";

function App() {
    const normalizedPath = window.location.pathname.replace(/\/+$/, "");

    if (normalizedPath === "/admin") {
        return <AdminPanel/>;
    }

    return <PublicSite/>;
}

export default App;
