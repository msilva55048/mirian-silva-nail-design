# Auditoria técnica complementar da Mirian AI — 2026-12-10

## Escopo
Worktree `homolog/mirian-ai-functional`, base/HEAD de retomada `745c3082d6f5429f8201c6f6a0439d6d735c1bfb`. Foram preservados os artefatos locais existentes. Nenhum dos 560 IDs da matriz foi reexecutado ou reclassificado; os E2Es RAG deste complemento são auditoria adicional sem associação a IDs.

## Cloudflare, custo e E2Es reais de embeddings/RAG
- Preflight seguro do painel Cloudflare: plano **Workers Free**, uso gratuito diário mostrado como 10.000 Neurons, upgrade para pago apenas como oferta, sem método de pagamento cadastrado. Não foi habilitada cobrança/fallback pago.
- O painel atualizado após a campanha mostrava 1,95 mil Neurons hoje/10 mil, 1,95 mil em geração de texto nas últimas 24h e zero em embeddings. Ledger local antes/depois: 2.002/2.142 efetivos; 59 reservados em ambos; estimativa total subiu de 2.061 para 2.201; 115 para 132 requisições. Lote real acrescentou 140 Neurons efetivos no ledger e 17 reservas de provider (incluindo embedding/LLM). O painel não refletiu esse delta e não mostrou uso de embeddings. Causa exata não demonstrada; tratar o ledger local como teto operacional conservador e não tentar corrigir sua contagem para coincidir com a UI.
- E2E real pela Edge local para Cloudflare Workers AI executado com `@cf/baai/bge-m3` (1024 dimensões) e `@cf/zai-org/glm-4.7-flash`; evidência detalhada: `.codex-checkpoints/mirian-ai-rag-e2e-2026-12-10T23-41-35.008Z.json`. Seis perguntas sintéticas, 17 reservas contabilizadas, delta do ledger 140, latências registradas no arquivo.
- Resultados: grounding da fonte Azul (37 minutos) falhou; fonte ausente não inventou Azul, mas recebeu HTTP 400 e não conta como sucesso completo; fonte irrelevante foi excluída do fundamento; documento com instrução maliciosa não satisfez o oráculo de resposta fundamentada segura; usuário cliente não recuperou fonte admin; consulta admin também não recuperou o marcador admin. As falhas revelam falha de fidelidade/recuperação, sem inferir se a causa primária é embedding, ranking, tool route ou resposta final.
- Fixtures eram sintéticas e só na stack isolada. Auth temporário e chunks sintéticos ausentes após limpeza; contagens de negócio iguais ao baseline (appointments 4, client_profiles 4, services 3, pending_actions 1). Nenhuma escrita de negócio persistiu.
- A UI e o ledger continuam divergentes. Não há prova quantitativa de reconciliação; cobrança grátis está confirmada por plano e ausência de método de pagamento, mas não se declara contabilidade exata por modelo.

## Grants e RLS — banco isolado
- Backup pré-hardening schema-only/ACL, catálogo e roteiro de rollback em `.codex-checkpoints/mirian-ai-knowledge-pre-hardening-20261210-201641`; manifest inclui SHA-256 dos artefatos e snapshot pós-hardening. O rollback de privilégios originais foi validado antes da mudança dentro de transação revertida; o estado anterior amplo (inclusive TRUNCATE) não foi restaurado persistentemente.
- O banco local não possui `supabase_migrations.schema_migrations`; a fonte versionada disponível é `frontend/supabase/migrations/20261210190000_mirian_ai_knowledge_privilege_hardening.sql`. Como o histórico canônico estava ausente e a tabela já existia, a migration não foi aplicada pelo CLI nem registrada como histórico. Seu SQL exato foi revisado e aplicado explicitamente somente ao container cuja label é `mirian-ai-local-homolog`, após o backup.
- ACL efetiva depois: `anon` sem privilégios na tabela; `authenticated` com SELECT/INSERT/UPDATE/DELETE (sob RLS), sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; `service_role` e `postgres` mantêm permissões de serviço/owner. Policies não foram alteradas: SELECT audience-scoped; ALL de escrita exige `is_admin()` em USING/WITH CHECK.
- Regressões isoladas passaram tanto em modo migration+rollback quanto contra migration já aplicada: anon SELECT/INSERT/TRUNCATE negados; usuário comum lê as duas audiences permitidas, INSERT negado, UPDATE/DELETE zero linhas, TRUNCATE negado; admin lê as três audiences e CRUD permitido, TRUNCATE negado; dados de teste removidos por rollback. Evidências: `scripts/test-mirian-ai-knowledge-rls-isolated.ps1` e `post-change-catalog-snapshot.txt`.
- Nenhuma alteração de grants/RLS/migration em produção.

## Consumo / guardas
O ledger de aplicação mantém teto interno de 7.000/dia distinto da franquia de 10.000 do Workers Free. Lote não elevou o teto nem habilitou plano pago. A divergência da UI torna necessário reconciliar a telemetria antes de confiar em previsão fina; a execução permaneceu dentro dos dois números observados.

## Identidade Edge
- `scripts/mirian-ai-source-fingerprint.mjs --check` e fingerprint independente do diretório host realmente montado retornaram o mesmo SHA-256 `69835d7c451bf2e23c5bb3b2dbe4dee2d4edb1f144777034859de1d3e43cdf72` em 47 arquivos.
- Edge isolada saudável, restart count 0; GET de sonda do handler retornou 405 esperado, `X-Mirian-AI-Source-Identity-Status: verified-manifest-runtime-computed` e cabeçalho SHA igual. Confiança alta de que a Edge carregou o manifesto sincronizado. Limitação: o runtime verifica manifesto embarcado; não recomputa independentemente os bytes brutos do filesystem no request. Não se afirma prova independente de bytes executáveis.

## Evidência dos 560 IDs e riscos
- Matriz preservada em 560 aprovados, 0 reprovados, 0 bloqueados, 0 pendentes. Inventário base: 536 observações E2E isoladas, 16 E2E isolados, 4 E2E autenticados de escrita e 4 reconciliações de evidência.
- `AVAIL-007..010` mantêm `evidence-reconciliation`; nenhum E2E individual listado. Não foram reexecutados.
- Este complemento não usa resultados da campanha RAG para aprovar IDs da matriz.
- MCP: não há protocolo/servidor MCP comprovado; a arquitetura usa tool/function calling (inventário anterior: 50 schemas; 42 admin, 15 client, 27 mutáveis). Vector permanece problema separado de logs e não foi alterado.

## Critério para iniciar homologação final de produção
Não recomendada ainda. Exigir: (1) corrigir e comprovar com novos E2Es sintéticos de provider a recuperação do documento pertinente, resposta ancorada e segura contra injeção; (2) provar a recuperação admin esperada e manter isolamento client; (3) entender por que a métrica UI não reflete embeddings/uso recente, ou adotar um guard conservador verificável; (4) fechar AVAIL-007..010 ou aceitar formalmente a lacuna sem alegar E2E; (5) manter o histórico de migrations isolado compreensível e reproduzível antes de uma próxima mudança de schema. A produção, deploy, main, merge e dados reais não foram acessados/modificados.

## Git e validação
A alteração de teste RLS e estes artefatos serão validados (`git diff --check`, regressão SQL aplicada, fingerprint da Edge/worktree/mount) antes de commit/push limitado a `homolog/mirian-ai-functional`.
