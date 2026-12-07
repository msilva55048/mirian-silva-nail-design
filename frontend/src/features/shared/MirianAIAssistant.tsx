import {useCallback, useEffect, useRef, useState, type FormEvent} from "react";
import {supabase} from "../../lib/supabase";
import {encodeAssistantImage, imageMetadata, MAX_ASSISTANT_IMAGES, prepareAssistantImage, releaseAssistantImages, type AssistantImage} from "./mirianAiAttachments";
import {SpeechTranscriptAccumulator, type SpeechRecognitionEventLike} from "./speechRecognitionTranscript";
import "./mirian-ai.css";

type Message = {role: "user" | "assistant"; content: string};
type Proposal = {id: string; tool_name: string; summary: string; expires_at: string; attachment_ids?: string[]};
type Link = {label: string; url: string};
type AssistantResponse = {reply?: string; error?: string; proposals?: Proposal[]; links?: Link[]};
type SupabaseFunctionError = {name?: string; message?: string; context?: unknown};
const MAX_CONTEXT_MESSAGES = 12;
type SpeechRecognitionErrorEventLike = {error?: string};
type VoiceDiagnostics = {audioStarted: boolean; speechStarted: boolean; errorCode: string; finalTranscript: string; partialTranscript: string};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous?: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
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
  const [autoSpeech, setAutoSpeech] = useState(() => localStorage.getItem("mirian-ai-auto-speech") === "true");
  const [selectedVoice, setSelectedVoice] = useState(() => localStorage.getItem("mirian-ai-speech-voice") ?? "");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const speechGeneration = useRef(0);
  const [voicePhase, setVoicePhase] = useState<"idle" | "checking" | "starting" | "listening" | "speech">("idle");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const userIdRef = useRef<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const attachmentsRef = useRef<AssistantImage[]>([]);
  const commandAbortRef = useRef<AbortController | null>(null);
  const commandIdRef = useRef<string | null>(null);
  const voiceResultRef = useRef(false);
  const voiceDiagnosticsRef = useRef<VoiceDiagnostics>({audioStarted: false, speechStarted: false, errorCode: "", finalTranscript: "", partialTranscript: ""});
  const voiceTranscriptAccumulatorRef = useRef(new SpeechTranscriptAccumulator());

  function stopSpeech() {
    speechGeneration.current += 1;
    window.speechSynthesis?.cancel();
    setSpeaking(null);
  }

  function speak(text: string, index: number) {
    if (!window.speechSynthesis || !voices.length || recognitionRef.current || voicePhase !== "idle") return;
    if (speaking === index) { stopSpeech(); return; }
    stopSpeech();
    const generation = speechGeneration.current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "pt-BR";
    utterance.voice = voices.find((voice) => voice.voiceURI === selectedVoice) ?? voices.find((voice) => /fem|female|maria|francisca/i.test(voice.name)) ?? voices[0];
    utterance.onend = utterance.onerror = () => { if (speechGeneration.current === generation) setSpeaking(null); };
    setSpeaking(index);
    window.speechSynthesis.speak(utterance);
  }

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const update = () => setVoices(synth.getVoices().filter((voice) => voice.localService && /^pt[-_]BR$/i.test(voice.lang)));
    update();
    synth.addEventListener("voiceschanged", update);
    return () => { synth.removeEventListener("voiceschanged", update); synth.cancel(); };
  }, []);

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
      window.speechSynthesis?.cancel();
      setSpeaking(null);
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
      const functionError = invokeError as SupabaseFunctionError;
      const response = functionError.context instanceof Response ? functionError.context : null;
      const status = response?.status;
      const statusMessage = status === 401
        ? "Sua sessao administrativa expirou. Entre novamente e tente de novo."
        : status === 403
        ? "Sua conta nao tem autorizacao para usar a Mirian AI."
        : status === 429
        ? "O limite de uso da Mirian AI foi atingido ou ja existe um comando em andamento. Aguarde antes de tentar novamente."
        : status === 408 || status === 504
        ? "A consulta excedeu o tempo limite. Confira o resultado antes de repetir o comando."
        : typeof status === "number" && status >= 500
        ? "A Mirian AI esta temporariamente indisponivel por uma falha interna. Nenhuma resposta foi confirmada."
        : functionError.name === "FunctionsFetchError"
        ? "Falha de conexao com a Mirian AI. O navegador nao recebeu uma resposta valida da funcao; confira a rede e o acesso CORS."
        : functionError.name === "FunctionsRelayError"
        ? "O servico de funcoes do Supabase esta temporariamente indisponivel. Tente novamente mais tarde."
        : null;
      throw new Error(detail || statusMessage || "Nao foi possivel concluir a solicitacao. Nenhuma resposta funcional foi recebida.");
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
      if (response.reply) {
        setMessages([...next, {role: "assistant", content: response.reply}]);
        if (autoSpeech) speak(response.reply, next.length);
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
      const reply = response.reply ?? "Operação concluída.";
      setMessages((current) => [...current, {role: "assistant", content: reply}]);
      if (autoSpeech) speak(reply, messages.length);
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

  async function startVoiceInput() {
    stopSpeech();
    const speechWindow = window as Window & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("O reconhecimento de voz não está disponível neste navegador. Você pode digitar o comando.");
      return;
    }
    if (!window.isSecureContext) {
      setError("O Chrome bloqueou o microfone porque esta página não está em um contexto seguro. Abra localhost ou HTTPS.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Este navegador não disponibilizou o microfone para a página. Abra em localhost ou HTTPS e confira as permissões do Chrome.");
      return;
    }
    setError("");
    setVoicePhase("checking");
    setListening(false);
    setVoiceTranscript("");
    voiceResultRef.current = false;
    voiceDiagnosticsRef.current = {audioStarted: false, speechStarted: false, errorCode: "", finalTranscript: "", partialTranscript: ""};
    voiceTranscriptAccumulatorRef.current.reset();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const inputTrack = stream.getAudioTracks()[0];
      if (!inputTrack || inputTrack.readyState !== "live") {
        throw new Error("no-live-audio-track");
      }
    } catch (caught) {
      setVoicePhase("idle");
      const name = caught instanceof DOMException ? caught.name : "";
      const messages: Record<string, string> = {
        NotAllowedError: "O Chrome ou o Windows bloqueou o microfone. Confira a permissão de Microfone para este site e para aplicativos da Área de Trabalho.",
        NotFoundError: "O Windows não apresentou um microfone disponível. Confira a entrada selecionada nas configurações de Som.",
        NotReadableError: "O microfone está ocupado ou indisponível no Windows. Feche outros aplicativos que estejam usando a entrada e tente de novo.",
        SecurityError: "O Chrome bloqueou o microfone. Abra a página em localhost ou HTTPS e confira as permissões.",
      };
      setError(messages[name] ?? "Não consegui abrir a entrada de áudio do Windows. Confira o microfone padrão e tente novamente.");
      return;
    }
    stream.getTracks().forEach((track) => track.stop());

    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = true;
    recognition.onstart = () => setVoicePhase("starting");
    recognition.onaudiostart = () => {
      voiceDiagnosticsRef.current.audioStarted = true;
      setVoicePhase("listening");
      setListening(true);
    };
    recognition.onspeechstart = () => {
      voiceDiagnosticsRef.current.speechStarted = true;
      setVoicePhase("speech");
    };
    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const snapshot = voiceTranscriptAccumulatorRef.current.update(event);
      setVoiceTranscript(snapshot.transcript);
      voiceDiagnosticsRef.current.finalTranscript = snapshot.finalTranscript;
      voiceDiagnosticsRef.current.partialTranscript = snapshot.partialTranscript;
    };
    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      const code = event.error ?? "unknown";
      voiceDiagnosticsRef.current.errorCode = code;
      const existingTranscript = voiceTranscriptAccumulatorRef.current.snapshot().transcript;
      if (existingTranscript) {
        voiceResultRef.current = true;
        setDraft(existingTranscript);
        setVoiceTranscript(existingTranscript);
      }
      setVoicePhase("idle");
      const messages: Record<string, string> = {
        "not-allowed": "O microfone está bloqueado. Permita o acesso ao microfone para este site nas configurações do Chrome.",
        "service-not-allowed": "O navegador não permitiu o serviço de reconhecimento de voz.",
        "no-speech": "Não detectei fala. Toque em Falar e diga o comando em português.",
        "audio-capture": "Não encontrei um microfone disponível. Confira o microfone selecionado no Windows.",
        network: "O reconhecimento de voz falhou por um problema de rede. Tente novamente ou digite o comando.",
        aborted: "A captura de voz foi interrompida antes da transcrição. Toque em Falar e tente novamente.",
      };
      setError(messages[code] ?? `O reconhecimento de voz falhou (${code}). Tente novamente ou digite o comando.`);
      setListening(false);
    };
    recognition.onend = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setListening(false);
      setVoicePhase("idle");
      const diagnostics = voiceDiagnosticsRef.current;
      if (voiceResultRef.current || diagnostics.errorCode) return;
      const transcript = voiceTranscriptAccumulatorRef.current.snapshot().transcript;
      if (transcript) {
        voiceResultRef.current = true;
        setDraft(transcript);
        setError(diagnostics.partialTranscript
          ? "A transcricao pode estar incompleta. Revise antes de enviar."
          : "Revise o texto reconhecido antes de enviar.");
      } else if (!diagnostics.audioStarted) {
        setError("O reconhecimento encerrou sem confirmar a captura do microfone. Verifique a entrada selecionada e a permissão do Chrome/Windows.");
      } else if (!diagnostics.speechStarted) {
        setError('O microfone foi aberto, mas o Chrome não detectou fala. Fale após aparecer "Ouvindo" e confira se a entrada não está muda.');
      } else {
        setError("O Chrome detectou fala, mas não concluiu a transcrição. Confira a conexão e tente novamente; o texto não foi enviado.");
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (caught) {
      setVoicePhase("idle");
      setListening(false);
      const name = caught instanceof DOMException ? caught.name : "";
      setError(name === "NotAllowedError" || name === "SecurityError"
        ? "O Chrome bloqueou o acesso ao microfone. Libere a permissão do site e tente novamente."
        : "Não consegui iniciar a captura de voz. Feche outra gravação ativa e tente novamente.");
    }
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
          {messages.map((message, index) => <div className={`mirian-ai-message mirian-ai-message--${message.role}`} key={`${index}-${message.role}`}>{message.content}{message.role === "assistant" && voices.length > 0 && <button type="button" className="mirian-ai-secondary" disabled={voicePhase !== "idle"} onClick={() => speak(message.content, index)} aria-label={speaking === index ? "Interromper resposta" : "Ouvir resposta"}>{speaking === index ? "Parar" : "Ouvir"}</button>}</div>)}
          {speaking !== null && <p className="mirian-ai-status">Respondendo por voz.</p>}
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
          {voices.length > 0 && <div className="mirian-ai-controls">
            <label><input type="checkbox" checked={autoSpeech} onChange={(event) => { setAutoSpeech(event.target.checked); localStorage.setItem("mirian-ai-auto-speech", String(event.target.checked)); if (!event.target.checked) stopSpeech(); }} /> Respostas por voz</label>
            <label>Voz <select value={selectedVoice} onChange={(event) => { setSelectedVoice(event.target.value); localStorage.setItem("mirian-ai-speech-voice", event.target.value); }}><option value="">Automática</option>{voices.map((voice) => <option value={voice.voiceURI} key={voice.voiceURI}>{voice.name}</option>)}</select></label>
          </div>}
          <div className="mirian-ai-controls">
            <button type="button" className="mirian-ai-secondary" onClick={() => void startVoiceInput()} disabled={busy || voicePhase !== "idle"} aria-label="Falar comando">{listening ? "Ouvindo…" : "🎙 Falar"}</button>
            {voicePhase !== "idle" && voicePhase !== "checking" && <button type="button" className="mirian-ai-secondary" onClick={() => recognitionRef.current?.stop()}>Parar</button>}
            <button type="submit" disabled={busy || !draft.trim()}>{busy ? "Aguarde…" : "Enviar"}</button>
          </div>
          <p className="mirian-ai-status" aria-live="polite">{voicePhase === "checking" ? "Verificando se o microfone do Windows está disponível…" : voicePhase === "starting" ? "Reconhecimento iniciado. Aguarde 'Ouvindo' para falar." : voicePhase === "speech" ? `Fala detectada em português (Brasil). ${voiceTranscript || ""}` : voicePhase === "listening" ? `Ouvindo em português (Brasil). ${voiceTranscript || "Fale agora."}` : null}</p>
        </form>
      </section>}
      <button type="button" className="mirian-ai-launcher" onClick={() => setVisible((current) => !current)} aria-expanded={visible} aria-label={visible ? "Fechar Mirian AI" : "Abrir Mirian AI"}>
        {visible ? "×" : "✦"}<span>{visible ? "Fechar" : "Mirian AI"}</span>
      </button>
    </div>
  );
}
