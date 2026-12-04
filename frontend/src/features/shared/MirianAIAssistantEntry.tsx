import {lazy, Suspense, useCallback, useEffect, useRef, useState} from "react";
import {supabase} from "../../lib/supabase";
import "./mirian-ai-entry.css";

const MirianAIAssistant = lazy(() => import("./MirianAIAssistant"));

export default function MirianAIAssistantEntry() {
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [assistantRequested, setAssistantRequested] = useState(false);
  const userIdRef = useRef<string | null>(null);

  const applySessionUser = useCallback((nextUserId: string | null) => {
    if (userIdRef.current !== nextUserId) {
      setIsAdmin(false);
      if (userIdRef.current !== null) setAssistantRequested(false);
      userIdRef.current = nextUserId;
    }
    setUserId(nextUserId);
    if (!nextUserId) {
      setIsAdmin(false);
      setAssistantRequested(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({data, error}) => {
      if (active) applySessionUser(error ? null : data.session?.user.id ?? null);
    }).catch(() => {
      if (active) applySessionUser(null);
    });
    const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, session) => {
      applySessionUser(session?.user.id ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applySessionUser]);

  useEffect(() => {
    let active = true;
    setIsAdmin(false);
    if (!userId) return () => { active = false; };
    const verifyAdmin = async () => {
      try {
        const {data, error} = await supabase.rpc("is_admin");
        if (active) setIsAdmin(!error && data === true);
      } catch {
        if (active) setIsAdmin(false);
      }
    };
    void verifyAdmin();
    window.addEventListener("focus", verifyAdmin);
    const interval = window.setInterval(verifyAdmin, 60_000);
    return () => {
      active = false;
      window.removeEventListener("focus", verifyAdmin);
      window.clearInterval(interval);
    };
  }, [userId]);

  if (!userId || !isAdmin) return null;

  return (
    <div className="mirian-ai-root" data-testid="mirian-ai-admin-entry">
      {assistantRequested ? (
        <Suspense fallback={<button className="mirian-ai-launcher" type="button" disabled>Carregando Mirian AI</button>}>
          <MirianAIAssistant key={userId} initiallyVisible />
        </Suspense>
      ) : (
        <button
          className="mirian-ai-launcher"
          type="button"
          aria-label="Abrir Mirian AI"
          onClick={() => setAssistantRequested(true)}
        >
          <span>Mirian AI</span>
        </button>
      )}
    </div>
  );
}
