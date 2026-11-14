# Auditoria de 14/11/2026 — horários, Web Push e remarcação

## Produção encontrada

Domínio confirmado pelo alias: agendamentosmiriansilva.com.br. Projeto efetivo `prj_HsMLWdtoHhV1xeeAgnyWCjnEYWDY`, equipe `team_KRTt6XjAAWnRhu07rLXUyfVn`.

Deployment `dpl_8s9Qo76HKGAi4zy4DESpTxZcoRv9`, READY, sem metadados Git. O push anterior havia recebido 403; `origin/main` permanecia em `378c1abe18c6bbc60298495bc5d04f39a25bf32a`. A tentativa imediatamente anterior `dpl_84zpzptr8UdrqRa5wLgsBRiwVwyp` falhou porque a pasta `frontend` não foi enviada. O deploy seguinte concluiu.

Fonte recuperada: commit `378c1ab` mais os ajustes de horário em App.tsx, domain.ts e dynamicSchedule.ts e o tratamento de erros de reserva. O build reconstruído antes das novas correções reproduziu **byte a byte** `/assets/index-DzmIq1Ba.js`, SHA-256 `34a1daf89c0fe9b7a68cae351fbb6bc62d2971746243127f647a60dcbb4992f1`. Assim a comparação não depende de assumir o commit de um deploy sem metadados. Nenhuma alteração pendente do workspace original foi copiada.

## Causas confirmadas

1. **Web Push:** o bundle publicado contém `function go(){return!1}` para `hasWebPushConfiguration()`. O build omitiu `VITE_WEB_PUSH_VAPID_PUBLIC_KEY`, embora ela exista em Production. Cliente e ADM são bloqueados antes de `Notification.requestPermission()`. Não foi uma falha causada pelo algoritmo de horários: foi a configuração do build usado na mesma publicação. Assinaturas existentes continuaram com envios registrados pelo backend; isso comprova aceitação pelos serviços, não exibição em aparelhos.
2. **Cliente:** a inscrição física podia aparecer ativa antes da confirmação no backend; o primeiro registro não aguardava o worker ativo. Falhas de ativação ficavam fora do modal. Esses pontos foram corrigidos e testados separadamente.
3. **Remarcação:** `complete_finished_appointments` conclui automaticamente atendimentos cujo fim passou. `saveAppointmentChanges` alterava data/hora/serviço sem modificar o status, e reconstruía a resposta localmente, sem ler o registro persistido. `shouldShowAppointmentInAdminAgenda` exclui futuros `completed`. Portanto o mesmo registro aparecia concluído no histórico e desaparecia da agenda futura.
4. **Lembretes após remarcação:** `client_push_reminders` e a chave de deduplicação da central consideravam apenas o ID do atendimento. Um envio anterior impedia o lembrete de uma nova ocorrência. A chave agora inclui o instante agendado, mantendo os registros antigos.

## Correções

- Preservados o bloqueio público das 15h, os limites tradicionais 13h–17h, exceções manuais válidas e as âncoras das terças de 2027, incluindo 15h30.
- Build online exige URL Supabase, chave pública e VAPID válidas e rejeita placeholders. Só `VITE_MAINTENANCE_MODE="true"` dispensa essa validação. O limite de importação de manutenção previamente publicado foi recuperado dos seis arquivos preservados, pois o último upload havia usado a entrada antiga.
- Cliente aguarda worker ativo, confirma inscrição e desativação no backend e mostra erros dentro da central. Nenhuma chave VAPID foi rotacionada.
- Remarcação de atendimento encerrado exige confirmação explícita para reabrir. A atualização compara ID, status, data e hora anteriores para não sobrescrever conclusão ou edição concorrente. A interface usa o registro retornado pelo banco.
- Trigger impede futuro `completed`, exige autorização administrativa para reabrir e limpa somente marcadores da ocorrência anterior. Auditoria privada preserva os registros antes/depois. RLS e políticas das tabelas existentes permanecem intactas.
- Lembrete de manutenção pendente da conclusão reaberta é marcado `skipped`, preservando a evidência; nova conclusão real pode rearmá-lo. Lembretes já enviados não são apagados.
- Lembretes de duas horas ganham uma chave por ocorrência. O backfill só associa registros antigos quando o horário atual coincide com a janela original de envio; registros de horários antigos permanecem preservados.

## Caso de 15/11 às 13h

Foi encontrado exatamente um registro no horário informado, com status `completed`. O evento original aponta 14/11 às 09h; o lembrete de manutenção registra conclusão automática em 14/11 às 13h UTC. Não existe coluna `completed_at` em `appointments`: a evidência de conclusão está em `client_maintenance_reminders`. O atendimento é o mesmo ID, não uma duplicidade. A correção operacional é condicionada ao ID, data, hora e status conferidos e conserva um snapshot local privado e a auditoria no banco. Resultado da operação e identificadores da publicação são registrados no relatório final da execução.

Correção operacional confirmada às 18h16 de 14/11 (São Paulo): o mesmo registro passou a `confirmed`, com `confirmation_sent_at=null` (rótulo **Agendado**). O RPC real `get_my_client_appointments_v2` devolveu esse estado no contexto da cliente. Existe uma única linha com o ID e um evento `reopened` com o estado anterior; nenhum atendimento futuro permaneceu `completed`. O lembrete de manutenção da conclusão antiga foi preservado como `skipped`. A migration aplicada é `20261114211439_admin_reschedule_status_integrity`; `client-web-push` está ACTIVE na versão 12. Isso verifica banco/RPC; não substitui login real em um aparelho da cliente.

## Verificação e limites

Testes executam as funções reais de agendamento, handlers da aplicação, lifecycle de Push, SQL em Postgres isolado e a função de despacho. Navegador real cobre cliente/ADM a 390 e 1440 pixels, clique no sino, central, contador da cliente, permissões concedida/negada e inscrição simulada. O registro e a ativação do Service Worker local são reais. Nenhum teste de entrega a aparelhos reais foi realizado: o usuário informou que não há contas de teste.

Resultado antes da publicação: **329 testes passaram, zero falhas**, quatro cenários de navegador e um registro real do worker passaram; TypeScript e build de produção aprovados. Também foi confirmado que o build online rejeita placeholders e que o bundle de manutenção não importa a aplicação normal.

A central ADM já era um controle de Push com lista vazia, sem histórico persistente nem contador de lidas; as mensagens WhatsApp pendentes são um recurso separado, preservado. Não foi inventado um histórico administrativo nem confundido esse contador com mensagens Web Push.

Não houve alteração de login, credenciais, Service Worker, RLS existente ou agendamentos de outras clientes. Nenhum cron foi interrompido. Abas abertas precisam recarregar para usar o novo frontend.

Referência de implementação SQL: [documentação oficial de triggers](https://supabase.com/docs/guides/database/postgres/triggers).
