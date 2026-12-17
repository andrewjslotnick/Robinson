# Robinson app (build steps 1 to 4)

Run from `app/` with Node 22.5+ (uses built-in `node:sqlite`, no npm dependencies).

- `npm run seed` loads Grain House into `workspaces/grain-house.db` (one SQLite file per client) and applies invites from `ROBINSON_INVITES` or the gitignored `invites.local.json`.
- `npm test` runs the suite. `npm run eval` prints catch and false-flag rates by case type (code only). Add `--replay` (recorded model verdicts) or `--live` (needs `ANTHROPIC_API_KEY`, model from `ROBINSON_CHECK_MODEL`).
- `npm start` serves `POST /api/clients/:id/integrity-check` with `{input,text,sourceDate,trigger}`; triggers: `submit_for_approval`, `retire`, `source_upload`.

Layout: `logic/` ported v4 modules; `src/integrity.js` code check then model check (model advises only, failure returns `unchecked`, never `clear`); `src/shortlist.js` JS port of `code/shortlist.py`; `prompts/` prompt v2; every model call is stored in the workspace table `model_calls`.

Sign-in: magic links (`src/auth.js`), 15 min single-use links, 14 day sessions, hashes only stored, per-client membership checked on every `/api/clients/:id` route. Invite with `auth.grant(email, clientId)`. No email provider is wired: set `ROBINSON_MAILER=console` to print links in development.

Not done yet: live-model run, 20 harder cases, UI, retire and source-upload UI flows, email provider, deploy.

## Step 6 (narrow set) and seed findings
- `public/index.html`: sign-in, entries (approve, reject, retire), propose entry, check a source, model-call log. Lifecycle in `src/flows.js`: submit, retire and source upload each run the check; a flagged or `unchecked` result blocks until a person types a reason, which is logged. Approve never calls the model. Not built yet: Ask Robinson, social module, source extraction, calendar, offerings, freshness screens.
- Seed fix: the 65% CMO entry existed only in the test copy (`#problem1` in `seed/harness_records.json`); changed to 54% in that copy. The main export never had 65%.
- Test copy vs main export: 44 of 177 test-copy records differ from the main export (wording or status), 4 exist only in the test copy, 8 only in the main export. Example: `#desc6` is the positioning line in the test copy and a different text in the main export. Run against the main export, the code check catches 8 of 40, because the expected tags no longer point at the same text. The labeled cases need re-targeting before the suite means anything on the main export.

## Re-targeting the cases to the main export (proposed, needs approval)
`app/seed/retarget_proposals.json` lists the 16 affected cases with a reason each (14 re-targeted, 2 excluded because the positioning line is not stored in the main export). `app/seed/test_cases_main_DRAFT.json` applies them: 58 cases. Code check on it: 10 of 38 conflicts, 0 of 20 clean flagged. Not yet usable for user claims until the proposals are approved, the model is run live on it, and the 20 independent harder cases are added.
