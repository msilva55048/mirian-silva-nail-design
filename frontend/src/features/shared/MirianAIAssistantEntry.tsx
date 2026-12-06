import {lazy, Suspense, useCallback, useEffect, useRef, useState} from "react";
import {supabase} from "../../lib/supabase";
import "./mirian-ai-entry.css";

const MirianAIAssistant = lazy(() => import("./MirianAIAssistant"));

export default function MirianAIAssistantEntry() {
  const [userId, setUserId] = useState<string | null>(null);
  const [assistantRequested, setAssistantRequested] = useState(false);
  const userIdRef = useRef<string | null>(null);

  const applySessionUser = useCallback((nextUserId: string | null) => {
    if (userIdRef.current !== nextUserId) {
      if (userIdRef.current !== null) setAssistantRequested(false);
      userIdRef.current = nextUserId;
    }
    setUserId(nextUserId);
    if (!nextUserId) setAssistantRequested(false);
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

  if (!userId) return null;

  return (
    <div className="mirian-ai-root">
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
