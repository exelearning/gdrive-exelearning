# AGENTS.md — gdrive-exelearning

Static web app that opens `.elpx` files from Google Drive in the official eXeLearning editor and saves
them back. Published at <https://exelearning.github.io/gdrive-exelearning/>. `CLAUDE.md` only imports
this file.

## Project conventions

- This is a **static Vite + TypeScript web app**. Do not add a backend, server-side session storage,
  server-side secrets or a refresh-token flow.
- Packages are **read, never rewritten**. Two places open an `.elpx`:
  - The preview of `/open` and `/view` (`src/elpx/zip-reader.ts`) extracts it in the browser with
    `fflate`, within limits on compressed size, entry count and decompressed size. The Service Worker
    (`public/runtime/sw.js`) serves the entries to a sandboxed iframe.
  - `src/elpx/zip-extract.ts` reads the single entry `screenshot.png` after a save, to push it as the
    Drive thumbnail.
- Saving is a passthrough: the bytes that the editor exports go to Drive unchanged. Do not parse,
  patch or regenerate `content.xml`.
- Package content is untrusted. Every entry path goes through `normalizeEntryPath`
  (`src/elpx/paths.ts`); keep the limits in `zip-reader.ts` and the sandbox in `iframe-renderer.ts`.
- Keep `base: '/gdrive-exelearning/'` in the Vite configuration.
- Use plain browser APIs and minimal dependencies. Do not introduce React, Vue, Angular, server
  frameworks, Google client SDKs or state-management libraries unless explicitly requested.
- Do not implement a new editor. The editor is the static eXeLearning one, installed under
  `public/editor/`, which is not committed: only its `.gitkeep` is tracked.
- Use English for source code, identifiers, comments and documentation.

## Map

| Path | Role |
|---|---|
| `src/main.ts` | Router: `/`, `/open`, `/create`, `/view` |
| `src/pages/` | One module per route; `open-viewer.ts` and `open-editor.ts` are the two modes of `/open` |
| `src/auth/` | Google Identity Services token client |
| `src/drive/` | Drive API: state, download, upload, thumbnail, public links |
| `src/editor/` | Iframe with the editor, its bootstrap and the postMessage protocol |
| `src/elpx/`, `src/sw/` | Package reader, validation and sandboxed preview |
| `src/i18n/` | Twelve languages; `locales/en.ts` defines the keys |
| `src/ui/` | Dialogs, editor and viewer shells |
| `.editor-version` | Editor release used by CI and the deployment |

## Commands

```sh
npm ci
cp .env.example .env.local   # VITE_GOOGLE_CLIENT_ID and VITE_GOOGLE_API_KEY
make download-editor         # latest release; EXELEARNING_EDITOR_REF=vX.Y.Z to pin one
make dev
npm run ci                   # Biome
npm run typecheck
npm test                     # Vitest, src/**/*.test.ts
npm run build
```

Run the last four before submitting: they are the checks of CI. Add focused tests for parsing, state,
Drive helpers and conflict logic. Do not claim that a workflow, build or deployment works without fresh
command output.

`make build-editor` builds the editor from source with Bun instead of downloading it.
`check-editor-releases.yml` updates `.editor-version` every day and starts the deployment.

## Editor integration

Read [docs/editor-integration.md](docs/editor-integration.md) before touching `src/editor/`. In short:

- Load the editor by writing its transformed HTML to `iframe.srcdoc`, never with `iframe.src`.
- Inject the `<base>` tag and `window.__EXE_EMBEDDING_CONFIG__` before any editor script.
- Do not synthesize `EXELEARNING_READY` or `DOCUMENT_LOADED`. `OPEN_FILE_SUCCESS` means that the file is
  ready.
- The parent page owns the only "Save" button; the editor's own is hidden with `hideUI`.
- `editor-boot.ts` replaces the editor's `handleSaveRequest`. Check whether it is still needed when the
  editor version changes.

## Drive UI integration UX

- The Drive UI integration sends users to `/open?state=<URL-encoded JSON>` and
  `/create?state=<URL-encoded JSON>`. Parse the state immediately and replace
  the URL with `history.replaceState(null, '', '?fileId=…')` (or
  `?folderId=…`) so the address bar stays readable while the editor is loaded.
- On both routes, attempt a **silent** Google authorization
  (`requestAccessToken({ prompt: 'none', interactive: false })`) on page load
  and start the open/create flow if it succeeds. This is the only way to
  bypass the intermediate "Authorize and open" click for users who have
  already granted access, since Google Identity Services rejects
  `prompt: 'consent'` calls without a user gesture for first-time consent.
- Disable the visible "Authorize and …" button while the silent attempt is
  in flight to avoid racing the same `pendingRequest` in the token client.
  Re-enable it (and surface a "Click … to continue" hint) only after the
  silent attempt has settled with an error.
- Mirror wp-exelearning's "Saving…" overlay
  (`assets/js/exelearning-editor.js`): a full-screen blocking modal with a
  spinner during `requestSave` + Drive upload, switched to an error state
  with a Close button on failure. Implementation lives in
  `src/ui/dialogs.ts` (`SavingModal`). The share flow uses `ShareDialog`
  from the same module: confirm the consequence first, then show the link
  with a copy button, or Drive's refusal with the in-domain fallback. Never
  use `window.prompt` for the link.
- The editor toolbar should show "eXeLearning – &lt;filename&gt;" on the left,
  a "Save to Drive" button with an inline Drive logo SVG, and a "Close" button
  on the right. Hide the in-editor "Save" via `hideUI` so the parent button is
  the only save affordance.

## Google OAuth and Drive conventions

- Use Google Identity Services token model:
  - Load `https://accounts.google.com/gsi/client`.
  - Use `google.accounts.oauth2.initTokenClient`.
  - Store access tokens in memory only.
  - Do not use refresh tokens.
  - Do not include a client secret.
- Required scopes:
  ```text
  https://www.googleapis.com/auth/drive.file
  https://www.googleapis.com/auth/drive.install
  ```
- Drive API calls must use `fetch`.
- Always pass:
  ```http
  Authorization: Bearer <token>
  ```
- When available, pass resource keys with:
  ```http
  X-Goog-Drive-Resource-Keys: FILE_ID/RESOURCE_KEY
  ```
- Download `.elpx` content with `files.get?alt=media`.
- Save existing files with:
  ```text
  PATCH /upload/drive/v3/files/{fileId}?uploadType=media
  ```
- Before saving, fetch metadata again and compare `version` or `modifiedTime` with the open snapshot.
- If the remote file changed, show overwrite, save as copy, and cancel choices.
- If `capabilities.canDownload` is false, stop with a clear error.
- If `capabilities.canEdit` is false, open read-only and disable saving.
- Public links: create the permission with `permissions.create`
  (`type: anyone`, `role: reader`, `allowFileDiscovery: false`) under the
  existing `drive.file` scope; only enable the share button when
  `capabilities.canShare` is not false. The `/view` page fetches metadata
  and media with `?key=<API key>` and no `Authorization` header.

## Route conventions

- `/` is the home page, styled like a Google Drive entry point (plain white,
  pill buttons, 1 px borders, no marketing hero):
  - app title and one sentence on what the app does
  - "Connect Google Drive" button; after authorization it is replaced by
    "Open Google Drive" and "New project in Drive"
  - "How it works" in three steps, using Drive's own wording
  - a "System check" line (Google client, editor, connection)
- `/open` is the Google Drive Open URL endpoint.
- `/create` is the Google Drive New URL endpoint.
- `/view` is the public, no-login viewer (`?fileId=…[&resourceKey=…]`). It
  authenticates with the API key only and must never request OAuth.
- Parse and validate Google Drive `state` parameters before requesting OAuth tokens.
- Keep route code thin; put reusable auth, Drive, editor, and UI behavior in their own modules.

## Code style and structure

- Prefer explicit TypeScript interfaces for Drive metadata, Drive state, editor messages, and save payloads.
- Keep browser globals typed in the module that uses them.
- Keep DOM creation simple; avoid framework-like abstractions.
- Use `URL` and `URLSearchParams` for URL manipulation.
- Use structured APIs for JSON parsing and request building.
- Avoid ad hoc string manipulation except where building multipart upload bodies or injected iframe bootstrap HTML requires it.
- Keep comments short and only where they explain non-obvious integration behavior.
- Every user-facing string goes through `t()` from `src/i18n`. Keys live in
  `src/i18n/locales/en.ts`; the other eleven locale files are typed against
  it, so adding a key means adding it to all of them (typecheck fails
  otherwise). Locale resolution is `?hl=` → remembered choice → browser
  languages → `en`, mirroring the eXeLearning static editor; pass
  `currentLocale()` to the editor's embedding config. Translations other
  than English were machine-produced and are marked for native review.
- Do not add broad abstractions until there are at least two real call sites that benefit from them.

## Deployment

`deploy.yml` publishes `dist/` to GitHub Pages on every push to `main`, with the editor of
`.editor-version`. To run your own copy, see [SELF-HOSTING.md](SELF-HOSTING.md).

When you need the documentation of a library or of a Google API, look up the current one instead of
relying on memory.
