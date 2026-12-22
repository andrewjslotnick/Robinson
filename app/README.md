# Robinson app

Production: https://robinson-sigma.vercel.app (Vercel project `robinson`). Branch: `claude/awesome-gates-dsncgb`. Run from `app/` with Node 22+ and `npm install`. This file is the current state; `REBUILD_PLAN.md` holds the design notes and known limits. Update both in the same commit as any change.

## What is live

| Page | What it is |
|---|---|
| `/proto` | The product's UI: the v4 prototype (`ui_reference/robinson_v4_index.html`) hosted with server storage, the integrity check on every record save, and Ask Robinson. Built by `scripts/sync_proto.js`. |
| `/v4` | Hand-built v4 shell from Stage 1 (Home, Harness, Activity, Check a source, Model calls). Kept until `/proto` replaces it. |
| `/` | The first narrow UI (entries, propose, check a source, model calls). |
| `/signin` | Magic-link sign-in. Every other page needs a session. |

Working on `/proto`: Brand Harness (propose, approve, reject, retire, edit), Home, Activity, Starter set, Records, client switcher, admin-only client creation, Ask Robinson (harness only, and harness and outside). Social Media shows sample data and does not change the harness. Calendar loads but is untested. Product Marketing, Competition, Performance and Brand RX are placeholders. Source uploads, extraction and Export are not live (the prototype's `sample`, `assets` and `downloads` capabilities are not provided). Web search is not built.

Clients: `grain-house` (the original data export; older than the prototype, kept as a regression snapshot) and `brindle-health` (the prototype's fictional demo client, entered through the live UI from its export; 43 approved records, four offering entries held because they restate approved text).

## Run and test
- `npm test` runs the suite (103 tests: suite, auth, flows, v4, store, proto, llm, builtfor, batch, metadata, ask, clients). `npm run eval` prints catch and false-flag rates by case type (code only); `--replay` uses recorded model verdicts, `--live` needs `ANTHROPIC_API_KEY`.
- `npm start` serves the app. `npm run seed` loads Grain House into a local workspace and applies invites.
- After changing `ui_reference/robinson_v4_index.html`, `scripts/proto_patches.js` or `public/proto-db.js`, run `node scripts/sync_proto.js`. `test/proto.test.js` fails if the committed `public/proto.html` drifts or differs from the prototype by anything but the listed patches.
- A local browser check with a stand-in model is the only way to test the panel offline. The real model is reachable only from production.

## Environment variables (names only; values live in Vercel)
| Name | Use |
|---|---|
| `ANTHROPIC_API_KEY` (production only) | Model calls: integrity check, Ask Robinson. `ROBINSON_CHECK_MODEL`, `ROBINSON_CHECK_MAX_TOKENS`, `ROBINSON_ASK_MAX_TOKENS`, `ROBINSON_ASK_MAX_CONTEXT` tune them. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Production storage (libSQL). Without them a local file is used. |
| `ROBINSON_INVITES` | `email:client,...` applied at first use after a deploy. No invite screen. |
| `ROBINSON_ADMINS` | `email,...` granted `admin` (may create clients) at first use after a deploy. It only adds. |
| `RESEND_API_KEY` (production holds it as `Robinson_Key`, the name it was first saved under), `ROBINSON_MAIL_FROM`, `ROBINSON_MAILER` | Sign-in email through Resend. `ROBINSON_MAILER=console` prints links in development. |
| `ROBINSON_WORKSPACES`, `ROBINSON_BASE_URL` | Local workspace folder and link base for tests and development. |

## Deploy
Pushing the branch builds a preview. Production is a promotion of a READY preview of the commit (Vercel dashboard, or `create_deployment` with the preview's `deploymentId` and `target: production`). Check `/api/me` after the alias attaches. `vercel.json` sends every path to `api/index.js` and includes `prompts/`, `public/`, `logic/` and `seed/` in the function (60 s limit). The model API key is not set on previews, so model behavior can only be tested on production.

## Layout
- `src/` `server.js` routes; `auth.js` magic links, sessions, memberships, global roles; `db.js` libSQL workspaces (one table of rows per client, plus `model_calls`); `store.js` the prototype's storage API and the integrity gate on record writes; `flows.js` submit, retire and source check for the old UIs; `integrity.js` code check, then model check on a shortlist; `shortlist.js`; `llm.js` the model client and call log; `ask.js` and `answer_rules.js` Ask Robinson.
- `logic/` ported v4 modules (`check.js`, `records.js`, ...). The prototype carries inline copies; edits go in both through `scripts/proto_patches.js`.
- `prompts/` the integrity-check prompt and the two Ask Robinson prompts (`ask_v2` harness only, `ask_o1` harness and outside). The version is stored on every logged call.
- `public/` the pages. `seed/` Grain House data copies. `test/` the suite.

## Integrity check
Code check, then a model check on a shortlist. The model advises only: a flagged or `unchecked` result (including a model failure) blocks the save until a person types a reason, which is logged; it never returns `clear` on failure. Approve never calls the model. A dry-run endpoint, `POST /api/clients/:id/integrity-check` with `{id,input,text,sourceDate,trigger}`, runs the check without saving; triggers are `submit_for_approval`, `retire`, `source_upload`.

Live rehearsal on Brindle (8 scripted cases, Dec 22): the check flagged 6 of 7 conflicts (changed number, changed period, opposite claim, different contact, wrong-field feature, restated mission); it did not flag a second customer segment, which the model judged consistent. A consistent new figure from the same report was flagged only because Period and source lines matched stored ones; fixed in `adcf654` (those bookkeeping lines no longer count as a copy of the claim; a changed Period still flags).

## Ask Robinson
`POST /api/clients/:id/ask`, modes `harness` and `outside`. Answers come from approved entries only, cited as `(Section / Input)`; the server verifies every citation and checks the finished answer against the client's own rules by code (words, never-say phrases, figures, retired names, numerals, hashtags, disclaimer) and lists model-judged rules separately as unverified. Outside mode adds a labeled list of outside thinking from the model's own knowledge (no web search, nothing current) that the same rules also check. Pending text is never sent; approved inputs with a change in review are named without the text. Details, limits and prompt notes: `REBUILD_PLAN.md`.

Live results (Dec 21 to 22, harness mode, 20 calls on Brindle and Grain House): no errors, 3 to 20 s per call, citations matched approved entries, off-topic questions refused, and it flagged real data errors in Grain House ("repitition is ok" in Principles; "1,000% improvement in performnce" and "1,1000%" in Product Marketing / Proof). A conflicting proposal (61% against the approved 54%) was blocked by the check and nothing was saved. Outside mode (`ask_o1`, Dec 22, Grain House, 8 questions): all 8 returned 200 in 5.8 to 31.9 s with no unparsed replies; no outside item contained a figure, study, quotation, price or date; a current-events question was declined rather than invented; sources the model cited but that were not approved were listed as unverified (3 on the LinkedIn post, 1 on positioning). Two issues seen on that run, fixed in `36ae2c7` (production since Dec 22): outside mode answered a general-knowledge question (capital of France) where harness mode refuses, so the prompt now tells it to decline anything that is not about the client's brand, marketing or communications work; and the model marked a deck rule as not met on a pricing page, so the server now drops any non-met judged rule whose note says it does not apply (code, tested) and the prompt says to leave such rules out. Re-run on Brindle Health after `36ae2c7` (same 8 questions adapted to the client): 8 of 8 returned 200 in 3.8 to 27.9 s with no unparsed replies and no figures in any outside item; the capital-of-France question was declined with an empty outside list (3.8 s); a current-events question was declined rather than invented; no judged rule came back not met, so the not-applicable filter was not seen firing live (it is covered by tests); 6 unapproved inputs the model cited on the CFO one-pager question were listed as unverified, and a banned phrase quoted as a warning was a note, not a failure.

## Work pieces (server side only; no UI yet, not deployed)
`/api/clients/:id/pieces` (`src/pieces.js`, collection `pieces`): a draft deliverable, first slice a text-only social post, with `GET` list and one, `POST` create, `PUT /:id` edit, `POST /:id/submit`, `POST /:id/review` (`decision: approve|changes`), `GET /:id/export`. Every call that checks text needs the input `catalog`, as Ask Robinson does. Statuses: `draft`, `in_review`, `changes_requested`, `approved`. Gates, enforced and tested: the text is checked by code against approved entries on create, edit, submit and approve (model-judged rules are not run and the check says so); a failed rule needs a typed reason of 3+ characters to go to review, and the reason and failed rules are stored and logged; any edit returns the piece to `draft` and clears the review and approval; approval stores the approver and the hash of the exact text checked, and fails if a rule has started failing since submission with no recorded reason; export works only on an approved piece whose text still matches the approved hash. Each step writes a log entry. Not built: the Save as draft button on an answer, the pieces list and review screen in the prototype, campaigns as their own record, splitting one answer into several pieces, the graphic, the calendar link. Any member can approve, including the piece's author, because member roles are not enforced.

## Sign-in, roles and clients
Magic links (`src/auth.js`): 15 minute single-use links, 14 day sessions, hashes only stored. Per-client membership is checked on every `/api/clients/:id` route, but the stored member role (`member`, `owner`) is not enforced: any member can read, edit and approve. Global roles are separate (`user_roles`; `admin` has `client.create`). Only an admin can create a client from the prototype's New client button. Invite someone with `auth.grant(email, clientId)` or `ROBINSON_INVITES`.

## Known gaps
- Member roles are not enforced; there is no read-only role and no invite or role screen.
- No per-user rate limit on the model routes. The figures check passes a number that appears anywhere in approved text.
- Outside thinking is the model's own knowledge: no web search, nothing current, and it can be stale.
- Social Media is sample data; uploads, extraction and Export are not live; Calendar is untested; web search is not built.
- Brindle: four offering entries are held (Denial Shield Description and Features, Appeal Desk Who it was built for and Payer-specific letters; each restates approved text) and Look is untouched. Grain House has two older pending changes (Corporate narrative / Descriptions, Audience / Decision process).
- Seed data: the 65% CMO entry exists only in the test copy of the data (the main export has 54%). 44 of 177 test-copy records differ from the main export, so the code check catches 10 of 38 conflicts on the main set (0 of 20 clean flagged); the approved re-targeted set is `seed/test_cases_main.json` (58 cases, approved Dec 17).
