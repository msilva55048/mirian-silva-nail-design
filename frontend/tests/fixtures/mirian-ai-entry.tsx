import {createRoot} from "react-dom/client";
import {supabase} from "../../src/lib/supabase";
import MirianAIAssistantEntry from "../../src/features/shared/MirianAIAssistantEntry";

(window as typeof window & {__mirianAiTestLogout: () => Promise<{error: unknown}>}).__mirianAiTestLogout = () => supabase.auth.signOut();
createRoot(document.getElementById("root")!).render(<MirianAIAssistantEntry />);
