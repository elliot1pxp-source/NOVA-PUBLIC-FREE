# NOVA codebase notes

This repository is a browser-first AI chat app built with Next.js 16, React 19, and the Vercel AI SDK. The product is a chat shell with three model modes (`instant`, `expert`, `coding`), local history, attachment handling, optional web search, and a small admin surface.

The important architecture fact is that the app keeps most user state in the browser (`localStorage`) while the server-side runtime keeps operational state in a storage abstraction (`lib/server-storage.ts`), which can use Redis, Upstash-like KV, files, or memory depending on environment.

## Stack

- Next.js 16.3.1 with App Router
- React 19.2.4
- TypeScript 5.7.3
- Tailwind CSS v4
- Vercel AI SDK (`ai`, `@ai-sdk/react`)
- Netlify deployment via `@netlify/plugin-nextjs`
- `localStorage` for chat history and client-side app state

## Main project layout

- [app/page.tsx](app/page.tsx): app shell and chat registry
- [components/chat-view.tsx](components/chat-view.tsx): primary chat UI and streaming request flow
- [app/api/chat/route.ts](app/api/chat/route.ts): server-side chat orchestration
- [lib/llm-providers.ts](lib/llm-providers.ts): model catalog, provider selection, retries, and fallback logic
- [lib/storage.ts](lib/storage.ts): client-side persistence for chats/messages/files/settings
- [lib/server-storage.ts](lib/server-storage.ts): server-side storage abstraction
- [lib/system-prompt.ts](lib/system-prompt.ts): loads the base system + mode prompts
- [lib/paid-tier.ts](lib/paid-tier.ts): paid-tier status and client state
- [lib/free-tier.ts](lib/free-tier.ts): quota enforcement logic
- [lib/agent-companion.ts](lib/agent-companion.ts): local agent execution bridge
- [app/api/search/route.ts](app/api/search/route.ts): search route used for retrieval tools
- [app/gihreheiedjvdkvhdkjpp1](app/gihreheiedjvdkvhdkjpp1): hidden admin console surface

## Route map

- `/`: main app shell rendered by [app/page.tsx](app/page.tsx)
- `/chat/[id]`: lightweight wrapper that renders the same app shell for a chat ID
- `/gihreheiedjvdkvhdkjpp1`: admin gate and console
- `/gihreheiedjvdkvhdkjpp1/login`: admin login page

The app does not use the Next.js router for most chat navigation. It uses native `history.pushState` / `replaceState` on the client to keep the URL in sync with the selected chat.

## How the app behaves

### Browser state

The main shell in [app/page.tsx](app/page.tsx) restores chat history from local storage, keeps a mounted set of chat views, and syncs the selected chat id to the URL. The app tracks a pending chat id for brand-new conversations and persists the last active chat.

### Chat request flow

A message is sent from the chat UI in [components/chat-view.tsx](components/chat-view.tsx) to the server route in [app/api/chat/route.ts](app/api/chat/route.ts). That route then:

- resolves the effective model and settings
- applies system prompt + mode prompt logic
- checks free-tier and paid-tier entitlements
- normalizes attachments and file payloads when present
- runs search or preprocessing when needed
- calls the configured provider stack through [lib/llm-providers.ts](lib/llm-providers.ts)
- streams the response back to the client in the AI SDK format

### Prompt system

Prompt file resolution happens in [lib/system-prompt.ts](lib/system-prompt.ts). It reads:

- [systemprompt.txt](systemprompt.txt)
- [initial_prompt.txt](initial_prompt.txt)
- [modeprompt_expert.txt](modeprompt_expert.txt)
- [modeprompt_coding.txt](modeprompt_coding.txt)

The app prefers admin overrides when present, but falls back to the repo prompt files otherwise.

## Storage model

### Client storage

[lib/storage.ts](lib/storage.ts) stores the user-facing app state in browser localStorage, including:

- chat metadata
- message payloads
- uploaded files
- per-model settings
- temporary / branch state
- last active chat id

### Server storage

[lib/server-storage.ts](lib/server-storage.ts) is the server-side persistence layer. It centralizes Redis/KV/file-based reads and writes for operational data like:

- paid codes
- global settings
- free-tier counters
- version metadata
- admin-related state

This keeps the project “single-tenant” and avoids a traditional relational DB.

## AI/provider layer

[lib/llm-providers.ts](lib/llm-providers.ts) defines the model catalog and fallback mechanism. In practice, it:

- maps each app model to primary and fallback providers
- handles provider auth and request rewriting
- enforces the paid-only gate for certain models
- retries failed calls and falls back when needed

The model names currently used by the app are essentially `instant`, `expert`, and `coding`, with the configuration rooted in the provider map and default thinking effort values.

## Admin / product surface

The admin console is not exposed as a normal page route in the main app tree. It sits under [app/gihreheiedjvdkvhdkjpp1](app/gihreheiedjvdkvhdkjpp1), and the auth flow checks request cookies/headers before allowing access. The actual console logic lives in the admin-client file within that folder.

The app also contains:

- paid-tier / code redemption flows
- free-tier quota enforcement
- status endpoints
- maintenance gating
- telemetry / analytics integration

## Design and UI notes

- The main styling lives in [app/globals.css](app/globals.css)
- Tailwind v4 is used, with a CSS-first design system
- The app includes rich markdown rendering and a few specialized UI blocks such as diagram and history rendering
- The project includes a custom `maintenance-gate` and several modal / overlay flows for paid access and settings

## Important caveats

- The repo contains generated or duplicated docs and files that are not source-of-truth; prefer the live app files in `app/`, `components/`, and `lib/`.
- The app is intentionally browser-first, so a lot of state durability is tied to the client instead of a backend DB.
- Several features are feature-flagged or environment-dependent, especially around admin access, free-tier usage, and model-provider configuration.
- The project is a custom app, not a stock Next.js starter; a number of patterns are specialized to its own chat, entitlement, and admin behavior.

## Where to start reading when changing code

1. [app/page.tsx](app/page.tsx)
2. [components/chat-view.tsx](components/chat-view.tsx)
3. [app/api/chat/route.ts](app/api/chat/route.ts)
4. [lib/llm-providers.ts](lib/llm-providers.ts)
5. [lib/storage.ts](lib/storage.ts)
6. [lib/server-storage.ts](lib/server-storage.ts)
7. [lib/system-prompt.ts](lib/system-prompt.ts)

This is the shortest path to understanding how the app wires client state, server orchestration, and model execution together.
