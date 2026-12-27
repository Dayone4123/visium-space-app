# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install       # Install dependencies
npm run dev       # Start dev server (Vite, hot reload)
npm run build     # Production build
npm run preview   # Preview production build locally
```

No test runner or linter is configured.

## Environment

Create `.env.local` with frontend keys if needed. Supabase credentials are managed on the VPS (not in `.env.local`).

## Architecture

Single-page React 18 + TypeScript app, built with Vite, styled with Tailwind CSS 4. Uses **HashRouter** (no server-side routing needed). The entire app is role-gated: after login, `App.tsx` renders one of three dashboards based on `user.role`.

**Live code is the repo root** (`App.tsx`, `components/`, `services/`, `types.ts`). The `src/` tree is a stale unused copy — do not edit it.

### Roles & Dashboards

| Role | Dashboard | Capabilities |
|------|-----------|--------------|
| `ADMIN` | `components/dashboards/AdminDashboard.tsx` | All users, projects, support tickets |
| `DESIGNER` | `components/dashboards/DesignerDashboard.tsx` | Own projects, clients, chat |
| `CLIENT` | `components/dashboards/ClientDashboard.tsx` | Assigned projects (read-only) |

All three roles share `ProjectWorkspace.tsx` for the project detail view (tabs, files, chat).

### Service Layer

All data access goes through `services/dataService.ts`. It contains:
- **Data mappers**: `mapProfileToUser()`, `mapDbProjectToApp()`, `mapDbFileToApp()`, `mapDbMessageToApp()` — convert Supabase rows to app types
- **CRUD**: projects, files, messages, support messages, questionnaires, users
- **Real-time**: `subscribeToMessages(projectId, callback)` via Supabase Postgres changes

Auth helpers are in `services/authService.ts`. Supabase client is initialized in `services/supabase.ts`. Object paths live in `services/storagePaths.ts`. Uploads go through `services/s3Service.ts` (Supabase Storage on the VPS, not Yandex).

### File Storage (per-user folders)

All new objects live in **Supabase Storage on the VPS in RF**. Bucket `project-files` is a tree per user:

```
{userId}/legal/TERMS_{ts}.pdf
{userId}/legal/PRIVACY_{ts}.pdf
{userId}/legal/primary_record_{ts}.json
{userId}/projects/{projectId}/{TAB_ID}/{ts}_{filename}
{userId}/projects/{projectId}/COVER/{timestamp}_{filename}
{userId}/projects/{projectId}/QUESTIONNAIRE/{designer|client}_{ts}.{ext}
```

Owner of a project folder is `client_id`, or `designer_id` until a client is assigned.

- Avatars: bucket `avatars`, `{userId}/{ts}.{ext}`
- Chat: bucket `chat-attachments`, `{userId}/chat/{projectId}/...` or `{userId}/support/...`
- Guests in support chat: `guests/{guestId}/support/...`

Registration (after OTP) writes `legal_log` (оферта + политика, IP с edge-функции) and uploads the PDF/JSON into `{userId}/legal/`. Designer uploads go into the client's project folders, keyed by workspace tab (`CONTRACT`, `VISUALIZATIONS`, …).

`files.storage_provider`: live rows are `supabase`. Yandex Object Storage support was removed after migration.

### Database (Supabase / PostgreSQL)

Key tables: `profiles`, `projects`, `files`, `messages`, `support_messages`, `project_questionnaires`, `deletion_requests`, `legal_log`.
All tables use Row-Level Security (RLS). Migrations are in `supabase/migrations/`.

### Supabase Edge Functions

Located in `supabase/functions/`:

| Function | Purpose |
|----------|---------|
| `generate-legal-docs` | IP + insert into `legal_log` on registration |
| `telegram-webhook` | Sends Telegram notifications |
| `telegram-bot` | Handles incoming Telegram messages (repo; may be undeployed) |
| `backup-to-gdrive` | Legacy Google Drive backup — do not enable (trans-border) |

## Key Files

- `types.ts` — TypeScript interfaces and enums (`UserRole`, `ProjectStatus`, `FileStatus`, `TabId`)
- `constants.tsx` — tab definitions with labels, icons, and order
- `App.tsx` — auth state, session management, top-level routing
- `services/dataService.ts` — single source of truth for all data operations
- `services/storagePaths.ts` — per-user Storage prefixes
- `services/s3Service.ts` — Supabase Storage upload/download/delete
- `components/dashboards/ProjectWorkspace.tsx` — core project interface (tabs, file list, chat, approval)

## Project Workspace Tabs

Defined in `constants.tsx` as `TABS`. Each tab maps to a `TabId` enum value and shows files filtered by `file.tabId`. Tabs: `ABOUT`, `MEASUREMENTS`, `CONTRACT`, `QUESTIONNAIRE`, `LAYOUTS`, `VISUALIZATIONS`, `DRAWINGS`, `PROCUREMENT`, `FINAL_PROJECT`, `OTHER`, `CONTACT`.

## State Management

No global state manager. All state is local React hooks. `App.tsx` holds auth state; dashboards hold their own project/file lists. Real-time chat uses `useEffect` with Supabase channel subscriptions, cleaned up on unmount.
