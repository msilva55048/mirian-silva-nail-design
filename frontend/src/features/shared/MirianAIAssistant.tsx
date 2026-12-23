import {useCallback, useEffect, useRef, useState, type FormEvent} from "react";
import {FunctionRegion} from "@supabase/supabase-js";
import {mirianAiFrontendVersion, mirianAiFunctionUrl, mirianAiIsolatedMode, readOnlyDoor, supabase} from "../../lib/supabase";
import {encodeAssistantImage, imageMetadata, MAX_ASSISTANT_IMAGES, prepareAssistantImage, releaseAssistantImages, type AssistantImage} from "./mirianAiAttachments";
import {useHoldToTalk} from "./useHoldToTalk";
import "./mirian-ai.css";

type Message = {role: "user" | "assistant"; content: string};
type Proposal = {id: string; tool_name: string; summary: string; expires_at: string; attachment_ids?: string[]};
type Link = {label: string; url: string};
type AssistantResponse = {reply?: string; error?: string; proposals?: Proposal[]; links?: Link[]; mirian_ai_version?: string};
type SupabaseFunctionError = {name?: string; message?: string; context?: unknown};
type AuthRefreshError = {name?: string; message?: string; status?: number; code?: string};
const MAX_CONTEXT_MESSAGES = 12;

function refreshFailureMessage(error: AuthRefreshError) {
  const code = (error.code ?? "").toLowerCase();
  if (error.name === "AuthRetryableFetchError" || error.status === 0 || error.name === "TypeError") {
    return "Falha de comunicação ao renovar sua sessão. Confira a conexão e tente novamente; sua sessão não foi declarada expirada.";
  }
  if (error.status === 400 || error.status === 401 || /refresh_token|invalid_grant/.test(code)) {
    return "Sua sessão expirou ou foi invalidada pelo Supabase Auth. Entre novamente.";
  }
  return "Não foi possível renovar sua sessão. Tente novamente; nenhuma permissão foi alterada.";
}

function sessionNeedsRefresh(expiresAt: number, nowMs = Date.now()) {
  return expiresAt <= Math.floor(nowMs / 1000) + 90;
}

function edgeCommunicationMessage(error: unknown) {
  return error instanceof TypeError
    ? "Falha de comunicação com a Edge Function local. Verifique se o serviço está ativo e se o navegador pode acessá-lo."
    : "Não foi possível comunicar com a Edge Function local.";
}
// Pelo IP da rede local (http) o navegador não oferece randomUUID; getRandomValues sempre existe.
function createCommandId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// A trava real fica na Edge Function; aqui só se evita oferecer o que ela recusa.
const writesEnabled = import.meta.env.VITE_MIRIAN_AI_WRITES_ENABLED === "true";

export default function MirianAIAssistant({initiallyVisible = false}: {initiallyVisible?: boolean}) {
  const [visible, setVisible] = useState(initiallyVisible);
  const [authenticated, setAuthenticated] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [attachments, setAttachments] = useState<AssistantImage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edgeVersion, setEdgeVersion] = useState("aguardando primeira resposta");
  const scrollRef = useRef<HTMLDivElement>(null);
  const userIdRef = useRef<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const attachmentsRef = useRef<AssistantImage[]>([]);
  const commandAbortRef = useRef<AbortController | null>(null);
  const commandIdRef = useRef<string | null>(null);

  useEffect(() => { attachmentsRef.current = attachments; }, [attachments]);

  const applySessionUser = useCallback((userId: string | null) => {
    if (userIdRef.current !== userId) {
      userIdRef.current = userId;
      releaseAssistantImages(attachmentsRef.current);
      attachmentsRef.current = [];
      setMessages([]);
      setProposals([]);
      setLinks([]);
      setAttachments([]);
      setError("");
      setDraft("");
    }
    setAuthenticated(Boolean(userId));
    if (!userId) setVisible(false);
  }, []);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({data}) => {
      if (alive) applySessionUser(data.session?.user.id ?? null);
    });
    const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, session) => {
      applySessionUser(session?.user.id ?? null);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, [applySessionUser]);

  useEffect(() => {
    scrollRef.current?.scrollTo({top: scrollRef.current.scrollHeight, behavior: "smooth"});
  }, [messages, proposals, error]);

  useEffect(() => () => {
    releaseAssistantImages(attachmentsRef.current);
  }, []);

  async function invoke(body: Record<string, unknown>, signal?: AbortSignal) {
    let data: unknown;
    let invokeError: SupabaseFunctionError | null = null;
    if (mirianAiFunctionUrl) {
      const {data: sessionData, error: sessionError} = await supabase.auth.getSession();
      let accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) {
        throw new Error(sessionError
          ? refreshFailureMessage(sessionError as AuthRefreshError)
          : "Sua sessão administrativa não está disponível. Entre novamente.");
      }
      const currentUserId = sessionData.session?.user.id ?? null;
      if (currentUserId !== userIdRef.current) applySessionUser(currentUserId);
      const expiresAt = sessionData.session?.expires_at;
      if (typeof expiresAt === "number" && sessionNeedsRefresh(expiresAt)) {
        const {data: refreshed, error: refreshError} = await supabase.auth.refreshSession();
        if (refreshError || !refreshed.session?.access_token) {
          throw new Error(refreshFailureMessage((refreshError ?? {name:"AuthSessionMissingError"}) as AuthRefreshError));
        }
        accessToken = refreshed.session.access_token;
      }
      const requestInit: RequestInit = {
        method: "POST",
        headers: {
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(50_000)].filter((item): item is AbortSignal => Boolean(item))),
      };
      let response: Response;
      try {
        response = await fetch(mirianAiFunctionUrl, requestInit);
      } catch (error) {
        throw new Error(edgeCommunicationMessage(error), {cause: error});
      }
      if (response.status === 401) {
        const {data: refreshed, error: refreshError} = await supabase.auth.refreshSession();
        if (refreshError || !refreshed.session?.access_token) {
          throw new Error(refreshFailureMessage((refreshError ?? {name:"AuthSessionMissingError"}) as AuthRefreshError));
        }
        accessToken = refreshed.session.access_token;
        (requestInit.headers as Record<string, string>).Authorization = `Bearer ${accessToken}`;
        try {
          response = await fetch(mirianAiFunctionUrl, requestInit);
        } catch (error) {
          throw new Error(edgeCommunicationMessage(error), {cause: error});
        }
      }
      try { data = await response.json(); } catch { throw new Error("A Edge Function local retornou uma resposta inválida."); }
      if (!response.ok) {
        const detail = (data as AssistantResponse | null)?.error;
        const statusMessage = response.status === 401
          ? "O Supabase Auth rejeitou o token após a renovação. Entre novamente."
          : response.status === 403
          ? "Sua conta não tem autorização administrativa para essa consulta."
          : response.status === 503
          ? "Falha de comunicação ao validar sua sessão. Tente novamente sem encerrar sua sessão."
          : null;
        throw new Error(detail || statusMessage || `A Edge Function local respondeu HTTP ${response.status}.`);
      }
    } else {
      const result = await supabase.functions.invoke("mirian-ai", {body, signal, timeout: 50_000, region: FunctionRegion.UsEast1}); // ao lado do banco (us-east-2)
      data = result.data;
      invokeError = result.error as SupabaseFunctionError | null;
    }
    if (invokeError) {
      const detail = (data as AssistantResponse | null)?.error;
      const functionError = invokeError as SupabaseFunctionError;
      const response = functionError.context instanceof Response ? functionError.context : null;
      const status = response?.status;
      const statusMessage = status === 401
        ? "Sua sessão administrativa expirou. Entre novamente e tente de novo."
        : status === 403
        ? "Sua conta não tem autorização para usar a Mirian IA."
        : status === 429
        ? "O limite de uso da Mirian IA foi atingido ou já existe um comando em andamento. Aguarde antes de tentar novamente."
        : status === 408 || status === 504
        ? "A consulta excedeu o tempo limite. Confira o resultado antes de repetir o comando."
        : typeof status === "number" && status >= 500
        ? "A Mirian IA esta temporariamente indisponível por uma falha interna. Nenhuma resposta foi confirmada."
        : functionError.name === "FunctionsFetchError"
        ? "Falha de conexão com a Mirian IA. O navegador não recebeu uma resposta válida da função; confira a rede e o acesso CORS."
        : functionError.name === "FunctionsRelayError"
        ? "O serviço de funcoes do Supabase esta temporariamente indisponível. Tente novamente mais tarde."
        : null;
      throw new Error(detail || statusMessage || "Nao foi possivel concluir a solicitação. Nenhuma resposta funcional foi recebida.");
    }
    const response = data as AssistantResponse;
    if (response.error) throw new Error(response.error);
    return response;
  }

  async function submitContent(rawContent: string) {
    const content = rawContent.trim();
    if (!content || busy) return;
    const next = [...messages.slice(-(MAX_CONTEXT_MESSAGES - 1)), {role: "user" as const, content}];
    setMessages(next);
    setDraft("");
    setError("");
    setBusy(true);
    const requesterId = userIdRef.current;
    const controller = new AbortController();
    const commandId = createCommandId();
    commandAbortRef.current = controller;
    commandIdRef.current = commandId;
    try {
      const response = await invoke({mode: "chat", command_id: commandId, messages: next, attachments: attachments.map(imageMetadata)}, controller.signal);
      if (requesterId !== userIdRef.current) return;
      if (response.mirian_ai_version) setEdgeVersion(response.mirian_ai_version);
      if (response.reply) {
        setMessages([...next, {role: "assistant", content: response.reply}]);
      }
      setProposals(response.proposals ?? []);
      setLinks(response.links ?? []);
    } catch (caught) {
      setError(controller.signal.aborted ? "Comando interrompido. Não envie novamente até conferir se o sistema terminou alguma operação pendente." : caught instanceof Error ? caught.message : "Falha ao processar o pedido.");
    } finally {
      if (commandAbortRef.current === controller) commandAbortRef.current = null;
      if (commandIdRef.current === commandId) commandIdRef.current = null;
      setBusy(false);
    }
  }

  const voice = useHoldToTalk((text) => void submitContent(text), setError);

  function cancelCurrentCommand() {
    commandAbortRef.current?.abort("user-cancelled");
    const commandId = commandIdRef.current;
    if (commandId) void invoke({mode: "cancel", command_id: commandId}).catch(() => undefined);
  }

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    await submitContent(draft);
  }

  async function startNewConversation() {
    if (busy) return;
    setBusy(true);
    try {
      await Promise.allSettled(proposals.map((proposal) => invoke({mode: "dismiss", pending_action_id: proposal.id})));
      setMessages([]);
      setProposals([]);
      setLinks([]);
      setDraft("");
      setError("");
      releaseAssistantImages(attachmentsRef.current);
      setAttachments([]);
    } finally {
      setBusy(false);
    }
  }

  async function confirmProposal(proposal: Proposal) {
    if (busy) return;
    setBusy(true);
    setError("");
    const requesterId = userIdRef.current;
    try {
      const chosenImages = (proposal.attachment_ids ?? []).map((id) => attachments.find((image) => image.id === id)).filter((image): image is AssistantImage => Boolean(image));
      if (chosenImages.length !== (proposal.attachment_ids?.length ?? 0)) throw new Error("Uma imagem desta proposta não está mais disponível. Anexe novamente e envie o comando.");
      const encodedImages = await Promise.all(chosenImages.map(encodeAssistantImage));
      const response = await invoke({mode: "confirm", pending_action_id: proposal.id, attachments: encodedImages});
      if (requesterId !== userIdRef.current) return;
      setProposals((current) => current.filter((item) => item.id !== proposal.id));
      if (response.mirian_ai_version) setEdgeVersion(response.mirian_ai_version);
      const reply = response.reply ?? "Operação concluída.";
      setMessages((current) => [...current, {role: "assistant", content: reply}]);
      const usedIds = new Set(proposal.attachment_ids ?? []);
      releaseAssistantImages(chosenImages);
      setAttachments((current) => current.filter((image) => !usedIds.has(image.id)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível concluir a ação.");
    } finally {
      setBusy(false);
    }
  }

  async function dismissProposal(proposal: Proposal) {
    if (busy) return;
    setBusy(true);
    const requesterId = userIdRef.current;
    try {
      await invoke({mode: "dismiss", pending_action_id: proposal.id});
      if (requesterId !== userIdRef.current) return;
      setProposals((current) => current.filter((item) => item.id !== proposal.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível cancelar a proposta.");
    } finally {
      setBusy(false);
    }
  }

  async function addImages(files: FileList | null) {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (attachments.length + selected.length > MAX_ASSISTANT_IMAGES) {
      setError(`Você pode anexar até ${MAX_ASSISTANT_IMAGES} imagens por vez.`);
      return;
    }
    setBusy(true);
    setError("");
    const prepared: AssistantImage[] = [];
    try {
      for (const file of selected) prepared.push(await prepareAssistantImage(file));
      setAttachments((current) => [...current, ...prepared]);
    } catch (caught) {
      releaseAssistantImages(prepared);
      setError(caught instanceof Error ? caught.message : "Não foi possível anexar a imagem.");
    } finally {
      setBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  }

  function removeImage(id: string) {
    const image = attachments.find((item) => item.id === id);
    if (image) releaseAssistantImages([image]);
    setAttachments((current) => current.filter((item) => item.id !== id));
  }

  if (!authenticated) return null;

  return (
    <div className="mirian-ai-root">
      {visible && <section className="mirian-ai-panel" aria-label="Assistente Mirian IA">
        <header className="mirian-ai-header">
          <div><strong>Mirian IA</strong><span>{mirianAiIsolatedMode ? `Homologação · frontend ${mirianAiFrontendVersion} · Edge ${edgeVersion}` : readOnlyDoor ? "Porta de teste · só consulta" : "Assistente do site"}</span></div>
          <div className="mirian-ai-header-actions">
            <button type="button" className="mirian-ai-new-chat" onClick={() => void startNewConversation()} disabled={busy}>Nova conversa</button>
            <button type="button" aria-label="Fechar assistente" onClick={() => setVisible(false)}>×</button>
          </div>
        </header>
        <div className="mirian-ai-messages" ref={scrollRef} aria-live="polite">
          {messages.length === 0 && <p className="mirian-ai-welcome">{writesEnabled ? "Escreva o que deseja consultar ou fazer no site." : "Pergunte sobre a agenda, clientes, horários e valores. Por enquanto eu só consulto."}</p>}
          {messages.map((message, index) => <div className={`mirian-ai-message mirian-ai-message--${message.role}`} key={`${index}-${message.role}`}>{message.content}</div> )}
          {busy && <div className="mirian-ai-status"><span>Processando…</span><button type="button" className="mirian-ai-secondary" onClick={cancelCurrentCommand}>Interromper comando</button></div>}
          {proposals.map((proposal) => <article className="mirian-ai-proposal" key={proposal.id}>
            <strong>Confirme esta ação</strong><p>{proposal.summary}</p>
            <div><button type="button" disabled={busy} onClick={() => void confirmProposal(proposal)}>Confirmar</button><button type="button" className="mirian-ai-secondary" disabled={busy} onClick={() => void dismissProposal(proposal)}>Cancelar</button></div>
          </article>)}
          {links.map((link) => <a className="mirian-ai-link" href={link.url} target="_blank" rel="noreferrer" key={link.url}>{link.label}</a>)}
          {error && <p className="mirian-ai-error" role="alert">{error}</p>}
        </div>
        <form className="mirian-ai-compose" onSubmit={(event) => void sendMessage(event)}>
          <textarea value={voice.listening ? voice.heard : draft} readOnly={voice.listening} onChange={(event) => setDraft(event.target.value)} placeholder={voice.listening ? "Ouvindo… solte para enviar." : writesEnabled ? "Escreva seu comando…" : "Ex.: quem vem amanhã?"} rows={2} disabled={busy} aria-label="Comando para Mirian IA" />
          {attachments.length > 0 && <div className="mirian-ai-attachments" aria-label="Imagens anexadas">
            {attachments.map((image) => <div className="mirian-ai-attachment" key={image.id}>
              <img src={image.previewUrl} alt={`Anexo ${image.name}`} />
              <span title={image.name}>{image.name}</span>
              <button type="button" aria-label={`Remover anexo ${image.name}`} disabled={busy} onClick={() => removeImage(image.id)}>Remover</button>
            </div>)}
          </div>}
          <input ref={imageInputRef} className="mirian-ai-file-input" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(event) => void addImages(event.currentTarget.files)} aria-label="Anexar imagens" />
            {writesEnabled && <button type="button" className="mirian-ai-secondary" onClick={() => imageInputRef.current?.click()} disabled={busy || attachments.length >= MAX_ASSISTANT_IMAGES}>Anexar foto</button>}
          <div className="mirian-ai-controls">
            <button type="button" className={voice.listening ? "mirian-ai-mic mirian-ai-mic--on" : "mirian-ai-mic"} disabled={busy} aria-label="Segure para falar" aria-pressed={voice.listening}
              onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setError(""); voice.start(); }}
              onPointerUp={voice.stop} onPointerCancel={voice.stop} onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) { event.preventDefault(); setError(""); voice.start(); } }}
              onKeyUp={(event) => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); voice.stop(); } }}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
            <button type="submit" disabled={busy || !draft.trim()}>{busy ? "Aguarde…" : "Enviar"}</button>
          </div>
        </form>
      </section>}
      <button type="button" className="mirian-ai-launcher" onClick={() => setVisible((current) => !current)} aria-expanded={visible} aria-label={visible ? "Fechar Mirian IA" : "Abrir Mirian IA"}>
        <span>{visible ? "Fechar" : "Mirian IA"}</span>
      </button>
    </div>
  );
}
