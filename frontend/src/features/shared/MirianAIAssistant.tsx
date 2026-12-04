import {useCallback, useEffect, useRef, useState, type FormEvent} from "react";
import {supabase} from "../../lib/supabase";
import {encodeAssistantImage, imageMetadata, MAX_ASSISTANT_IMAGES, prepareAssistantImage, releaseAssistantImages, type AssistantImage} from "./mirianAiAttachments";
import "./mirian-ai.css";

type Message = {role: "user" | "assistant"; content: string};
type Proposal = {id: string; tool_name: string; summary: string; expires_at: string; attachment_ids?: string[]};
type Link = {label: string; url: string};
type AssistantResponse = {reply?: string; error?: string; proposals?: Proposal[]; links?: Link[]};
const MAX_CONTEXT_MESSAGES = 12;
type SpeechRecognitionEventLike = {results: ArrayLike<ArrayLike<{transcript: string}>>};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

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
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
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
      recognitionRef.current?.stop();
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
    recognitionRef.current?.stop();
    releaseAssistantImages(attachmentsRef.current);
  }, []);

  async function invoke(body: Record<string, unknown>, signal?: AbortSignal) {
    const {data, error: invokeError} = await supabase.functions.invoke("mirian-ai", {body, signal, timeout: 50_000});
    if (invokeError) {
      const detail = (data as AssistantResponse | null)?.error;
      throw new Error(detail || invokeError.message || "Não foi possível falar com o assistente.");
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
    const commandId = crypto.randomUUID();
    commandAbortRef.current = controller;
    commandIdRef.current = commandId;
    try {
      const response = await invoke({mode: "chat", command_id: commandId, messages: next, attachments: attachments.map(imageMetadata)}, controller.signal);
      if (requesterId !== userIdRef.current) return;
      if (response.reply) setMessages([...next, {role: "assistant", content: response.reply}]);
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
      setMessages((current) => [...current, {role: "assistant", content: response.reply ?? "Operação concluída."}]);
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

  function startVoiceInput() {
    const speechWindow = window as Window & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("O reconhecimento de voz não está disponível neste navegador. Você pode digitar o comando.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript?.trim()) {
        setDraft("");
        void submitContent(transcript);
      }
    };
    recognition.onerror = () => setError("Não consegui reconhecer a fala. Tente novamente ou digite o comando.");
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError("");
    setListening(true);
    recognition.start();
  }

  if (!authenticated) return null;

  return (
    <div className="mirian-ai-root">
      {visible && <section className="mirian-ai-panel" aria-label="Assistente Mirian AI">
        <header className="mirian-ai-header">
          <div><strong>Mirian AI</strong><span>Assistente do site</span></div>
          <div className="mirian-ai-header-actions">
            <button type="button" className="mirian-ai-new-chat" onClick={() => void startNewConversation()} disabled={busy}>Nova conversa</button>
            <button type="button" aria-label="Fechar assistente" onClick={() => setVisible(false)}>×</button>
          </div>
        </header>
        <div className="mirian-ai-messages" ref={scrollRef} aria-live="polite">
          {messages.length === 0 && <p className="mirian-ai-welcome">Pode escrever ou falar o que deseja consultar ou fazer no site.</p>}
          {messages.map((message, index) => <p className={`mirian-ai-message mirian-ai-message--${message.role}`} key={`${index}-${message.role}`}>{message.content}</p>)}
          {busy && <div className="mirian-ai-status"><span>Processando…</span><button type="button" className="mirian-ai-secondary" onClick={cancelCurrentCommand}>Interromper comando</button></div>}
          {proposals.map((proposal) => <article className="mirian-ai-proposal" key={proposal.id}>
            <strong>Confirme esta ação</strong><p>{proposal.summary}</p>
            <div><button type="button" disabled={busy} onClick={() => void confirmProposal(proposal)}>Confirmar</button><button type="button" className="mirian-ai-secondary" disabled={busy} onClick={() => void dismissProposal(proposal)}>Cancelar</button></div>
          </article>)}
          {links.map((link) => <a className="mirian-ai-link" href={link.url} target="_blank" rel="noreferrer" key={link.url}>{link.label}</a>)}
          {error && <p className="mirian-ai-error" role="alert">{error}</p>}
        </div>
        <form className="mirian-ai-compose" onSubmit={(event) => void sendMessage(event)}>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Escreva seu comando…" rows={2} disabled={busy} aria-label="Comando para Mirian AI" />
          {attachments.length > 0 && <div className="mirian-ai-attachments" aria-label="Imagens anexadas">
            {attachments.map((image) => <div className="mirian-ai-attachment" key={image.id}>
              <img src={image.previewUrl} alt={`Anexo ${image.name}`} />
              <span title={image.name}>{image.name}</span>
              <button type="button" aria-label={`Remover anexo ${image.name}`} disabled={busy} onClick={() => removeImage(image.id)}>Remover</button>
            </div>)}
          </div>}
          <input ref={imageInputRef} className="mirian-ai-file-input" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(event) => void addImages(event.currentTarget.files)} aria-label="Anexar imagens" />
            <button type="button" className="mirian-ai-secondary" onClick={() => imageInputRef.current?.click()} disabled={busy || attachments.length >= MAX_ASSISTANT_IMAGES}>Anexar foto</button>
          <div className="mirian-ai-controls">
            <button type="button" className="mirian-ai-secondary" onClick={startVoiceInput} disabled={busy || listening} aria-label="Falar comando">{listening ? "Ouvindo…" : "🎙 Falar"}</button>
            {listening && <button type="button" className="mirian-ai-secondary" onClick={() => recognitionRef.current?.stop()}>Parar</button>}
            <button type="submit" disabled={busy || !draft.trim()}>{busy ? "Aguarde…" : "Enviar"}</button>
          </div>
        </form>
      </section>}
      <button type="button" className="mirian-ai-launcher" onClick={() => setVisible((current) => !current)} aria-expanded={visible} aria-label={visible ? "Fechar Mirian AI" : "Abrir Mirian AI"}>
        {visible ? "×" : "✦"}<span>{visible ? "Fechar" : "Mirian AI"}</span>
      </button>
    </div>
  );
}
