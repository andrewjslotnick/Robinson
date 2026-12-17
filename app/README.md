# Robinson app (build steps 1 to 4)

Run from `app/` with Node 22.5+ (uses built-in `node:sqlite`, no npm dependencies).

- `npm run seed` loads Grain House into `workspaces/grain-house.db` (one SQLite file per client).
- `npm test` runs the suite. `npm run eval` prints catch and false-flag rates by case type (code only). Add `--replay` (recorded model verdicts) or `--live` (needs `ANTHROPIC_API_KEY`, model from `ROBINSON_CHECK_MODEL`).
- `npm start` serves `POST /api/clients/:id/integrity-check` with `{input,text,sourceDate,trigger}`; triggers: `submit_for_approval`, `retire`, `source_upload`.

Layout: `logic/` ported v4 modules; `src/integrity.js` code check then model check (model advises only, failure returns `unchecked`, never `clear`); `src/shortlist.js` JS port of `code/shortlist.py`; `prompts/` prompt v2; every model call is stored in the workspace table `model_calls`.

Sign-in: magic links (`src/auth.js`), 15 min single-use links, 14 day sessions, hashes only stored, per-client membership checked on every `/api/clients/:id` route. Invite with `auth.grant(email, clientId)`. No email provider is wired: set `ROBINSON_MAILER=console` to print links in development.

Not done yet: live-model run, 20 harder cases, UI, retire and source-upload UI flows, email provider, deploy.
