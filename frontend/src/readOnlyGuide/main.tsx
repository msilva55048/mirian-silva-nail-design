import React, { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createRoot } from "react-dom/client";
import "./guide.css";

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const projectKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
const projectHost = (() => { try { return new URL(projectUrl).hostname; } catch { return ""; } })();
const functionUrl = import.meta.env.VITE_MIRIAN_AI_FUNCTION_URL?.trim() ?? "";
const expectedHash = import.meta.env.VITE_MIRIAN_AI_EXPECTED_SHA256?.trim().toLowerCase() ?? "";
const expectedVersion = import.meta.env.VITE_MIRIAN_AI_EXPECTED_VERSION?.trim() ?? "";
const frontendVersion = import.meta.env.VITE_MIRIAN_AI_FRONTEND_VERSION?.trim() ?? "commit não informado";
const productionHost = "gnayogtvonxzbmtpabbc.supabase.co";
const localFunctionOrigin = "http://127.0.0.1:8000";

type Probe = { ok: boolean; status: number; version: string; sha256: string; identity: string; error?: string };

function makeClient(): SupabaseClient {
  if (projectUrl.replace(/\/$/, "") !== `https://${productionHost}` || projectHost !== productionHost || !projectKey || functionUrl !== localFunctionOrigin || !/^[a-f0-9]{64}$/.test(expectedHash) || !expectedVersion) {
    throw new Error("A configuração não corresponde ao projeto e à Edge local autorizados.");
  }
  return createClient(projectUrl, projectKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

function App() {
  const client = useMemo(makeClient, []);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(localFunctionOrigin, { method: "GET", cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      const next: Probe = {
        ok: response.status === 405 && response.headers.get("X-Mirian-AI-Source-Identity-Status") === "verified-manifest-runtime-computed" && response.headers.get("X-Mirian-AI-Source-SHA256")?.toLowerCase() === expectedHash && response.headers.get("X-Mirian-AI-Function-Version") === expectedVersion,
        status: response.status,
        version: response.headers.get("X-Mirian-AI-Function-Version") ?? "ausente",
        sha256: response.headers.get("X-Mirian-AI-Source-SHA256") ?? "ausente",
        identity: response.headers.get("X-Mirian-AI-Source-Identity-Status") ?? "ausente",
      };
      if (body?.mirian_ai_source_sha256 && String(body.mirian_ai_source_sha256).toLowerCase() !== expectedHash) next.ok = false;
      if (active) setProbe(next);
    }).catch((e: unknown) => {
      if (active) setProbe({ ok: false, status: 0, version: "indisponível", sha256: "indisponível", identity: "indisponível", error: e instanceof Error ? e.message : "Edge local indisponível" });
    });
    return () => { active = false; };
  }, []);

  async function signIn(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      if (!probe?.ok) throw new Error("A identidade da Edge local não foi comprovada; autenticação desabilitada.");
      const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
      setPassword("");
      if (authError) throw new Error("Não foi possível autenticar. Confira o acesso no próprio formulário.");
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) throw new Error("O Supabase Auth não retornou uma sessão ativa.");
      const verified = await fetch(localFunctionOrigin, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: projectKey }, body: JSON.stringify({ mode: "auth_probe" }), cache: "no-store" });
      const verification = await verified.json().catch(() => ({}));
      if (!verified.ok || verification.authenticated !== true || verification.administrator !== true) {
        await client.auth.signOut({ scope: "local" });
        throw new Error("A Edge local não confirmou uma sessão administrativa autorizada.");
      }
      setAuthenticated(true); setEmail("");
    } catch (e) { setPassword(""); setError(e instanceof Error ? e.message : "Falha na autenticação."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    await client.auth.signOut({ scope: "local" }); setAuthenticated(false); setQuestion(""); setAnswer("");
  }

  async function ask(event: FormEvent) {
    event.preventDefault(); setError(""); setAnswer("");
    const text = question.trim();
    if (!text || text.length > 1000 || !probe?.ok || !authenticated) return;
    setBusy(true);
    try {
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) throw new Error("Sessão expirada; entre novamente.");
      const response = await fetch(localFunctionOrigin, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: projectKey },
        body: JSON.stringify({ mode: "chat", messages: [{ role: "user", content: text }], attachments: [] }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "A consulta foi recusada pela Edge local.");
      if (!Array.isArray(payload.proposals) || payload.proposals.length !== 0) throw new Error("A Edge retornou uma resposta fora do formato de consulta somente leitura.");
      setAnswer(typeof payload.reply === "string" ? payload.reply : "A consulta não retornou texto.");
      setQuestion("");
    } catch (e) { setError(e instanceof Error ? e.message : "Falha na consulta."); }
    finally { setBusy(false); }
  }

  return <main className="guide-shell">
    <header><div className="eyebrow">AMBIENTE DE HOMOLOGAÇÃO LOCAL</div><h1>Mirian AI</h1><p>Consultas reais em modo estritamente somente leitura</p></header>
    <section className="status-card" aria-live="polite">
      <h2>Conexões verificadas</h2>
      <dl><dt>Frontend</dt><dd className="mono">homolog/mirian-ai-functional · {frontendVersion}</dd>
      <dt>Supabase Auth e dados</dt><dd>{projectHost === productionHost ? `Produção · ${projectHost}` : "Destino recusado"}</dd>
      <dt>Edge chamada</dt><dd>Local · {localFunctionOrigin} · worktree atual</dd>
      <dt>Identidade runtime</dt><dd>{probe?.identity ?? "Verificando…"}</dd>
      <dt>Versão Edge</dt><dd className="mono">{probe?.version ?? "Verificando…"}</dd>
      <dt>SHA-256 runtime</dt><dd className="mono hash">{probe?.sha256 ?? "Verificando…"}</dd></dl>
      <p className={probe?.ok ? "good" : "bad"}>{probe ? (probe.ok ? "Edge local verificada antes da autenticação." : `Edge não validada (HTTP ${probe.status}). ${probe.error ?? "Identidade ou versão divergente."}`) : "Sonda GET sem pergunta ou alteração de dados…"}</p>
    </section>
    <section className="notice"><strong>Somente leitura:</strong> a Edge aceita apenas consultas determinísticas de agenda e serviços. Ações, confirmações, cancelamentos, clientes, mensagens, fotos e configurações são recusados no servidor. Nenhuma conversa é persistida nesta página. A Edge é local; as consultas autorizadas são feitas ao Supabase indicado acima.</section>
    {!authenticated ? <form className="card" onSubmit={signIn}>
      <h2>Entrar com sua sessão administrativa</h2><p>Digite suas credenciais somente neste formulário local seguro. Elas não são armazenadas nem registradas.</p>
      <label>E-mail<input autoComplete="username" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Senha<input autoComplete="current-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <button disabled={busy || !probe?.ok}>{busy ? "Verificando…" : "Entrar"}</button>
    </form> : <><section className="card"><div className="row"><h2>Consulta</h2><button className="secondary" onClick={() => void signOut()}>Sair</button></div><p>Exemplos: “Quais serviços estão cadastrados?”, “Quantos atendimentos tenho amanhã?” ou “Qual é meu próximo agendamento?”. A Edge só responde às rotas estritamente permitidas.</p>
      <form onSubmit={ask}><label htmlFor="question">Pergunta (até 1.000 caracteres)</label><textarea id="question" maxLength={1000} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} required /><button disabled={busy || !probe?.ok || !question.trim()}>{busy ? "Consultando…" : "Consultar"}</button></form>
      {answer && <div className="answer"><h3>Resposta</h3><p>{answer}</p></div>}
    </section></>}
    {error && <p className="error" role="alert">{error}</p>}
    <footer>Nenhuma pergunta ou ação é enviada até você usar “Consultar”. Login e perguntas ficam apenas em memória nesta guia.</footer>
  </main>;
}

createRoot(document.getElementById("readonly-root")!).render(<React.StrictMode><App /></React.StrictMode>);
