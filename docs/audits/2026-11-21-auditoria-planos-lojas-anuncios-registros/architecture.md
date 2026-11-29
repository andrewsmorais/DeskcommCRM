# Architecture — ChatAI Online scoped run (plans, store integrations, ad integrations, checkout)

Paths are relative to the target root `/home/claude`: `wt-seguranca/` is the multi-tenant CRM (fork of DeskcommCRM), `wt-qwen-geo/` is the sales landing page with the Asaas checkout.

## 1. Product, principals, protected resources
A self-hosted, multi-tenant WhatsApp sales CRM (Next.js 16 App Router + Supabase Postgres with RLS; workers drain an `event_log` table; a scheduler container calls `/api/v1/cron/*` with `INTERNAL_SECRET`). Tenants buy plans (Essencial < Impulso < Escala) on the landing page; `lib/billing/catalogo.ts` (`RECURSOS_DO_PLANO`, `desde`) decides what each plan unlocks, enforced by `verificarRecursoDoPlano`/`exigirRecursoDoPlano` (`lib/billing/acesso.ts`) only when `EXIGIR_ASSINATURA=true`, plus DB quota triggers for `authenticated` writers (migration 0563) and server-only billing events in `emit_event` (0564).
Principals: anonymous internet caller; holder of a capture path token (store / sales platform / Zapier / form); Nuvemshop (app-wide HMAC); Asaas (static webhook token); WhatsApp contact (first message text); tenant roles viewer<agent<manager<admin; support impersonation (`requireSupportWrite`); platform admin; cron caller; service-role worker handlers; AI agent turn.
Protected resources: tenant data isolation (contacts, leads, custom fields, attribution, credentials), plan entitlements (revenue), ad-platform credentials and the integrity of conversions reported to the tenant's ad accounts, outbound WhatsApp messages sent from the tenant's number, subscription state and charges (Asaas), LGPD lifecycle of personal data (IP/UA stored for Pinterest, raw webhook bodies).

## 2. Comparable baseline
Umbler Talk / Reportana-style CRMs connect stores by pasting a webhook URL and recover carts with templated WhatsApp messages (`wt-seguranca/docs/chataionline/comparacao-umbler-talk.md`). They accept the same "URL token is the credential" trade-off for platforms without signatures; calibration only.

## 3. Stack, deployment, offline limits
TypeScript; pnpm (CRM) / npm+pnpm (landing); Vitest unit tests run offline with mocks. Postgres invariants (`pnpm test:db`) need a server and cannot run inside the audit sandbox; a DB-dependent claim is source-only or `needs_validation`. Sandbox `/var/tmp/audit/sandbox.sh` (netns with only loopback, PID ns, verified read-only root, scratch-only writes, `env -i`, prlimit CPU 300 s / data 6 GB / 512 procs / 400 MB file, timeout 600 s). Promotion `/var/tmp/audit/promover.py`.

## 4. Entry surfaces and key source→sink paths
- Capture `POST wt-seguranca/app/api/v1/webhooks/in/[token]/route.ts`: path token → source/org; optional HMAC (x-chatai-signature, Shopify/Woo/Yampi base64, Kiwify/Cakto/Hotmart); `hmacSkipped` when the secret cannot be decrypted; plan gate `lojas` (store/sales notice) vs `webhooks` (generic) decided by whether the payload parses as a sales notice (`lib/webhooks/lojas.ts`, `plataformas-de-venda.ts`, "formato ChatAI" `evento_da_venda`); no body-size cap; writes `webhook_events_log.raw_body`, `webhook_lead_captures`, contacts/leads (`createLeadHandler`), moves deals by event (`negocio-da-venda.ts`), `custom_fields` (produto, valor, link_checkout ≤500, pix ≤600).
- Follow-up: `custom_fields` → `renderTemplate` (`lib/followup/campos-no-texto.ts`) → `fixed_body` WhatsApp send (`lib/followup/engine.ts`); Essencial allowed only manual or "recovery stage" triggers decided by stage NAME (`lib/billing/followup-pelo-chatbot.ts gatilhoParaOPlano`, publish route, engine `gatilhoDoFluxo`).
- Nuvemshop: webhook (org from body `store_id` before HMAC, app-wide `NUVEMSHOP_CLIENT_SECRET`) → `emit_event nuvemshop.order_*` → `lib/nuvemshop/pedido.handler.ts` (org from event row; GET /orders/{id}) → `lib/nuvemshop/captacao.ts` auto-creates a source and calls the capture route in-process; cron `nuvemshop-checkouts` across all stores.
- Tracking: `GET wt-seguranca/app/api/v1/rastreio/[id]` (public UUID; per id:IP rate limit with IP from first X-Forwarded-For) → click refs (`utm`, `query_raw.clique`, Pinterest `query_raw.cliente` IP+UA) → WhatsApp `[ref:TOKEN]` / `[dk1:…]` in the contact's first message (`lib/channels/pos-entrada.ts`) → `fn_estampar_atribuicao_de_anuncio` → `contacts.source_metadata`.
- Conversions: `lead.won`/`lead.stage_changed` → `lib/conversoes/envio.handler.ts` → `lerAtribuicao` → `lerCredencial` (`ad_platform_connections`, decrypted token) → transports Meta/Google/TikTok/Pinterest/Taboola (fixed hosts); credentials saved by admin server actions.
- Reporting: `app/app/ads/campanhas/page.tsx` (manager) → `fn_vendas_por_campanha` (definer, service_role only; 0566/0567).
- CRM billing: `billing/trocar-plano`, `billing/cancel` (admin), `admin/tenants/[id]/plano` (platform admin), cron `troca-de-plano-vencida`, Asaas calls before optimistic DB write.
- Plan gates added in many routes/engines (jev, voz, prospecting, cold-call, groups, automation, chatbot, routing, voice note extra in `send-message.ts`).
- Landing: `create-payment` (anonymous new account; in-memory IP rate limit; Turnstile only if configured; trial rule `lib/teste-gratis.ts` keyed on user-supplied CPF/CNPJ + card), `tokenize-card` (body `customer_id`), `check-payment` (Bearer + membership), Asaas `webhook` (static token; trusts body dueDate/status/value).

## 5. Trust boundaries and strongest source-visible control
Path token (≥8 chars, 60/min) and optional HMAC; plan gate before writes; org always from path token/integration row/session, never body; service role filtered by `organization_id`; definer SQL revoked from anon/authenticated; Nuvemshop HMAC timing-safe; Asaas token timing-safe; cron secret fail-closed; admin+MFA+support guard on credential writes.

## 6. Starting paths
See `run-metadata.json scope_paths` and each ledger unit.

## 7. Prior coverage
Prior runs 2026-11-14 (quick) and 2026-11-18 (standard) audited other features; no prior record shares a root cause with this scope; shared files changed since. All units are new. Prior findings outside this scope are not re-verified.

## 8. Companion selection
PROTOCOLS-RPC-AND-MESSAGING (webhook capture, Nuvemshop, event_log consumers, Asaas webhook); DATA-ISOLATION-AND-LIFECYCLE (tenant scope in service-role paths, attribution copies, LGPD for IP/UA and raw bodies); RESOURCE-EXHAUSTION-AND-AVAILABILITY (unbounded bodies, cron fan-out, operator spend); WEB-PROTOCOL-AND-AUTH (forwarded-header trust, signature/credential binding, checkout auth). Excluded: MEMORY-SAFETY (no native code), CLIENT-SIDE (no new DOM sinks of note; React escapes), SUPPLY-CHAIN (no dependency/CI change in scope), CLOUD (compose/scheduler change is one cron line), DESKTOP-MOBILE (none), AI-AND-LLM (scope adds no new model tool; voice-note guard is an entitlement check covered by access control).
