# Mirian Silva Nail Design

Site de agendamentos de um estúdio de unhas, em uso real: https://agendamentosmiriansilva.com.br

## O que faz
- Agendamento, remarcação e cancelamento pela cliente
- Painel da administradora: agenda, clientes, financeiro e lista de espera
- Indicações, avisos no celular e assistente de perguntas

## Tecnologias
React, TypeScript e Vite; Supabase (Postgres com RLS, autenticação e Edge Functions); Vercel.

## Como rodar
```bash
cd frontend
npm ci
npm run dev
```
As variáveis necessárias estão em `frontend/.env.example`. O build também exige `VITE_WEB_PUSH_VAPID_PUBLIC_KEY`.

## Verificações
```bash
npm run lint
npm run build
node --test tests/*.test.mjs
```
As mesmas rodam no GitHub a cada envio (`.github/workflows/testes.yml`).

## Pastas
- `frontend/src/features`: telas por área (`public`, `admin`, `shared`)
- `frontend/supabase`: migrations e Edge Functions
- `frontend/tests`: testes
