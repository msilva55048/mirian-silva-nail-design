import {useCallback, useEffect, useRef, useState} from "react";

type RecognitionResult = {isFinal: boolean; 0: {transcript: string}};
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: {results: ArrayLike<RecognitionResult>}) => void) | null;
  onerror: ((event: {error: string}) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

const recognitionClass = () => {
  const scope = window as unknown as {SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition};
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
};

/** O Android às vezes repete em cada resultado o que já veio no anterior. */
function joinTranscripts(results: ArrayLike<RecognitionResult>) {
  let text = "";
  for (let index = 0; index < results.length; index++) {
    const part = results[index][0].transcript.trim();
    if (!part) continue;
    text = part.toLocaleLowerCase("pt-BR").startsWith(text.toLocaleLowerCase("pt-BR")) ? part : `${text} ${part}`;
  }
  return text.trim();
}

const NOTHING_HEARD = "Não ouvi nada. Segure o microfone enquanto fala.";

/**
 * Grava só enquanto o botão está pressionado; ao soltar, entrega o texto para envio.
 * No celular o navegador pode ignorar stop() ou encerrar sozinho no meio da fala,
 * por isso quem decide o começo e o fim é o botão, não o reconhecedor.
 */
export function createHoldToTalk(Constructor: new () => Recognition, events: {
  onHeard: (text: string) => void;
  onDone: (text: string) => void;
  onProblem: (message: string) => void;
}, releaseGraceMs = 900) {
  let recognition: Recognition | null = null;
  let held = true;
  let finished = false;
  let before = "";
  let segment = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const all = () => `${before} ${segment}`.trim();

  function detach() {
    if (!recognition) return;
    recognition.onresult = recognition.onerror = recognition.onend = null;
    try { recognition.abort(); } catch { /* já encerrado */ }
    recognition = null;
  }
  function finish(problem?: string) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    detach();
    const text = all();
    events.onDone(text);
    if (!text) events.onProblem(problem ?? NOTHING_HEARD);
  }
  function listen() {
    const next = new Constructor();
    next.lang = "pt-BR";
    next.continuous = true;
    next.interimResults = true;
    next.onresult = (event) => {
      segment = joinTranscripts(event.results);
      events.onHeard(all());
    };
    next.onerror = (event) => {
      // Silêncio ou interrupção com o botão ainda apertado: onend religa.
      if (event.error === "aborted" || event.error === "no-speech") return;
      finish(event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Libere o microfone para este site nas permissões do navegador."
        : "Não consegui entender o áudio. Tente de novo.");
    };
    next.onend = () => {
      if (!held) return finish();
      before = all();
      segment = "";
      detach();
      listen();
    };
    recognition = next;
    try { next.start(); } catch { finish("Não consegui ligar o microfone. Tente de novo."); }
  }
  listen();

  return {
    release() {
      if (!held || finished) return;
      held = false;
      try { recognition?.stop(); } catch { /* encerra pelo tempo abaixo */ }
      timer = setTimeout(() => finish(), releaseGraceMs);
    },
    cancel() {
      finished = true;
      clearTimeout(timer);
      detach();
    },
  };
}

export function useHoldToTalk(onSpoken: (text: string) => void, onProblem: (message: string) => void) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const current = useRef<ReturnType<typeof createHoldToTalk> | null>(null);
  const deliver = useRef(onSpoken);
  useEffect(() => { deliver.current = onSpoken; });
  useEffect(() => () => current.current?.cancel(), []);

  const stop = useCallback(() => current.current?.release(), []);

  // Soltar o dedo em qualquer lugar, ou sair da tela, também encerra.
  useEffect(() => {
    if (!listening) return;
    const events = ["pointerup", "pointercancel", "touchend", "touchcancel", "blur"] as const;
    events.forEach((name) => window.addEventListener(name, stop));
    document.addEventListener("visibilitychange", stop);
    return () => {
      events.forEach((name) => window.removeEventListener(name, stop));
      document.removeEventListener("visibilitychange", stop);
    };
  }, [listening, stop]);

  function start() {
    if (current.current) return;
    const Constructor = recognitionClass();
    if (!Constructor || !window.isSecureContext) {
      onProblem(window.isSecureContext
        ? "Este navegador não reconhece voz. Use o Chrome, ou escreva a pergunta."
        : "O microfone só funciona em endereço seguro (https).");
      return;
    }
    setListening(true);
    let ended = false;
    const session = createHoldToTalk(Constructor, {
      onHeard: setHeard,
      onProblem,
      onDone: (text) => {
        ended = true;
        current.current = null;
        setListening(false);
        setHeard("");
        if (text) deliver.current(text);
      },
    });
    if (!ended) current.current = session;
  }

  return {listening, heard, start, stop};
}
