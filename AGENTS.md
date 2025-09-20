# Repository Guidelines

## Project Structure & Module Organization
- Root static site: `index.html`, `add.html`, `weekly.html`, `styles.css`, `app.js`, `add.js`, `weekly.js`, `ui.js`.
- API (Cloudflare Pages Functions): `functions/api/<resource>/...` (e.g., `functions/api/items/index.js`). Export `onRequestGet|Post|Put|Delete`.
- Database schema: `schema.sql` (SQLite/D1). Keep schema changes here.
- Config: `wrangler.toml` (Pages + D1 bindings, `vars` for env). `.wrangler/` is Wrangler state.
- Assets: images are currently in the repo root. Prefer small files; avoid committing large/binary dumps.

## Build, Test, and Development Commands
- Install deps (if needed): `npm install`
- Start local dev (Pages + Functions + D1): `wrangler pages dev .`
- Initialize local D1: `wrangler d1 execute inventario_paez --local --file=schema.sql`
- Quick DB check: `wrangler d1 execute inventario_paez --local --command "SELECT COUNT(*) FROM items;"`
- Deploy Pages: `wrangler pages publish .`

## Coding Style & Naming Conventions
- JavaScript (ES2020+), 2‑space indentation, semicolons, double quotes.
- Keep handlers small and pure; move helpers near usage.
- RESTful routes under `functions/api/<resource>`; group nested actions (e.g., `items/[id]/withdraw`).
- Exports: use `onRequestGet`, `onRequestPost`, etc. Return `Response` with `content-type: application/json` for APIs.
- Labels are normalized to `NUEVO|REPOSICION|STOCK`; avoid introducing new spellings.

## Testing Guidelines
- No automated tests yet. Validate APIs with curl:
  - List items: `curl "http://localhost:8788/api/items?limit=10&q=buzo"`
  - Create/merge item:
    `curl -X POST http://localhost:8788/api/items -H 'content-type: application/json' -d '{"name":"BUZO LIZZY","label":"Stock","merge":true}'`
- After schema changes, re‑run local init (see D1 command above).

## Commit & Pull Request Guidelines
- Use Conventional Commits: `feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `test:`.
- PRs must include: summary, linked issue, screenshots for UI, API examples for backend, and any DB changes with corresponding SQL updates.
- Keep changes focused and small. Update `schema.sql` and mention required Wrangler vars.

## Security & Configuration Tips
- Do not commit secrets. Use `wrangler secret put SHEETS_SECRET` and set public URLs in `[vars]`.
- D1 binding recognized as `DB`, `INVENTARIO_DB`, or `inventario_paez` (see `dbFromEnv`). Keep one configured in `wrangler.toml`.
