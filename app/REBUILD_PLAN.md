# v4 interface rebuild: plan and state

Live today (not v4): `public/index.html`, a narrow functional UI (entries, propose, check a source, model calls).
Extracted from v4, not yet wired into any page: `public/v4.css` (v4 stylesheet, lines 9-225 of the v4 file) and `public/catalog.js` (v4 icons, DOM helpers `h`/`ico`/`sq`, and the catalog `CAT`: 10 categories, 54 inputs, with prompts, hints and labels). Check: `CAT` loads and reports purpose:3 look:8 voice:7 audience:8 competitors:1 narrative:10 offer:7 messaging:1 diff:1 off:8.

## How v4 maps onto the new backend
- v4 input key (for example `narrative.positioning`) = `record.legacy.key`. An input's entries are the records with that key.
- v4 status per input: Live = has an approved record; Open for review = has a pending record; Not started = none. Review dates come from `v4_logic/freshness.js`.
- v4 "propose" = `POST /api/clients/:id/records` (runs the integrity check, blocks on flagged or unchecked until a reason is typed).
- Missing endpoints for the rebuild: `GET /log`, `GET /sources`, record edit (new revision), review-date set.

## Stages
1. Shell: v4 CSS, top bar, floating sidebar, light/dark, client menu. Home: attention list, Brand Harness grid of categories with status dots, recent changes. Harness: category tiles, input list with status, entry list per input with propose, approve, reject, retire. Activity (log). Keep Check a source and Model calls.
2. Editors: list-type and text-type input forms from the catalog (name plus description lines, by ICP and by offer), edit as new revision, review dates and freshness.
3. Offerings and ICPs (offerings sections, "Who it was built for").
4. Sources: file upload and extraction (prompt: search v4 for "Return only JSON"), source-driven proposals.
5. Ask Robinson panel, then the social module and calendar.

Branding assets (56 icons, logos, images) were not exported; the accent color per client is in `grain_house_data/clients.json`.

## Stage 1 status (built)
Served at `/v4` (`public/v4.html`, `public/v4.js`); the narrow UI stays at `/`. Shell, Home (attention list, Brand Harness grid, recent changes), Harness (propose, approve, reject, retire through the integrity-check API, acknowledge-with-reason), Activity, Check a source, Model calls. Added `GET /api/clients/:id/log`; static files carry their own content types. Fixed: approve, reject and retire failed on seeded rows (stored as `comp1`, looked up as `#comp1`).
Not in Stage 1: review dates and freshness (Stage 2), entries with keys outside the catalog (`offer.*`, `p.*`; Stage 3), `GET /sources`, record edit.

## Hosted prototype (Option A, live at `/proto`)

Decision: stop hand-building the v4 screens and host the prototype itself (`ui_reference/robinson_v4_index.html`).

- `/proto` serves `public/proto.html`, which `scripts/sync_proto.js` builds from the prototype file plus one script tag. Run it after the prototype changes; a test fails if the committed copy drifts.
- `public/proto-db.js` replaces the artifact's `window.claude.use('db')` with the authenticated per-client API (`/api/store/clients`, `/api/clients/:id/store/:col[/:rid]`). Other capabilities (`sample`, `assets`, `downloads`) return null, so Ask Robinson, source extraction, uploads and Export stay inactive until their server routes exist.
- Writes to `records` run the integrity check in `src/store.js`: a new pending wording, a pending change on an approved record, or an approved-to-retired move. Flagged or unchecked results return 409 and the page shows a dialog; the save goes ahead only with a typed reason (3+ characters), which is logged. Approving never calls the model.
- Signed-out visits to `/proto` go to `/signin?next=...`; the magic link returns to `next` (same-site paths only).
- Known limits: the Grain House seed differs from the prototype's own data (Product Marketing Category and Who it was built for show Not started there); record ids written by the old `/v4` flow use `#tag` while the prototype writes bare tags. Client creation is routed (admin only, see Roles). Uploads, source extraction, Export and the Social Media AI are not live.
- `/` (old UI) and `/v4` (hand-built) are unchanged until `/proto` is accepted.

## Roles and client creation

- Global roles live in `user_roles`, separate from per-client `memberships`. `auth.ROLES` maps a role to permissions (`admin` -> `client.create`); code checks permissions with `auth.can(email, 'client.create')`, never role names. A new role is one line in `ROLES`; assigning it is `auth.grantRole(email, role)`; removing it is `auth.revokeRole`.
- `ROBINSON_ADMINS="email,email"` grants `admin` at first use after a deploy. It only adds. Removal needs `revokeRole` (no UI for role management yet).
- `PUT /api/store/clients/:id` is what the prototype's "New client" button calls. A new client needs `client.create`; the creator becomes its `owner` member and a `client-created` log entry is written. An existing client can be updated only by its members (name, website, accent, v2Closed; the creation date is fixed). An admin cannot take over an existing client. Clients cannot be deleted here.
- `/api/me` now returns `roles` and `can.createClient`.
- The prototype generates ids like `cmxxcy928`, so data imported into a client created this way must target that generated id.

## Prototype patches (scripts/proto_patches.js)
`public/proto.html` is the prototype file plus one script tag plus these patches; `sync_proto.js` stops if one no longer matches exactly once, and `test/proto.test.js` checks nothing else differs. The prototype source is untouched. The records-module patches are mirrored in `logic/records.js`.
- A stale empty holder (left when Edit empties a pending entry) no longer hides items saved after it, and a repeat Edit reuses it.
- A failed save reports failure to `propose`, which puts the typed draft back and does not log a proposal that never happened.
- `proto-db.js` sends the record writes of one save as one `PUT records/_batch`: every record is checked, and none is written unless all pass.
Prototype owner: the same edits belong in the prototype's records module (`entryFor`, `reconcileEntry`) and in `save` and `propose`.

## Ask Robinson (harness only `ask_v2`, harness and outside `ask_o1`)
`POST /api/clients/:id/ask` with `{question, history, catalog, mode:'harness'|'outside'}` (`src/ask.js`; prompts `prompts/ask_robinson_prompt.md` `ask_v2` and `prompts/ask_robinson_outside_prompt.md` `ask_o1`).
- The server builds the model's context from stored records. Approved entries go in full; every other input goes by name and status only, so pending text is never sent. The browser sends only the question, the last 8 messages and the input catalog (keys, names, kinds, field names).
- Answers cite `(Section / Input)`. The server checks every cited entry and every key in `sources` against what is approved; anything else is reported as not found.
- `src/answer_rules.js` checks the finished answer by code: preferred and banned words, quoted phrases from Not to say, figures (each must appear in an approved entry), retired offering names, numerals (only when a mechanics rule asks for them), hashtags, and the approved results disclaimer shown with a cited result. Tone, positioning, free-text mechanics and constructions to avoid are judged by the model and reported as judged, not verified.
- Every call is in the model-call log under trigger `ask`, with its full input and output. A model failure answers 502 and invents nothing. A reply that is not the expected JSON is shown with nothing verified.
- Known limits: the whole approved harness is sent (Grain House about 30K characters, Brindle about 5K) and cut at `ROBINSON_ASK_MAX_CONTEXT` with a visible partial note; there is no per-user rate limit; the figures check passes a number if it appears anywhere in approved text; web search is not built, and a `mode` other than `harness` or `outside` answers 400. Outside mode (`mode: 'outside'`, prompt `ask_o1`, `prompts/ask_robinson_outside_prompt.md`): the answer stays built on approved entries with citations, and the model adds up to 6 outside items (`practice` or `general`, no statistics, studies, quotations, prices or dates), returned as `meta.outside` and shown under "Outside thinking, not from your harness". The code rules run over the answer and the outside text together, so an unapproved figure or a banned word in outside thinking fails. It uses the model's own knowledge only: no web search, nothing current, and the prompt says so. `basis` gains `harness_and_outside` and `outside_only`. The panel's "Harness and outside" pill is live. Outside mode declines questions that are not about the client's brand or marketing work (prompt instruction; behavior on the real model not yet re-checked), and judged rules whose note says they do not apply are dropped in code. Not built: web search for current events. The code check no longer reads a stretch made only of Period, Named source, Link and Date checked lines as a copy, so a second figure from the same report is not flagged for sharing them; the same Period line with a different number is still reported, and the edit is mirrored in the prototype's inline copy of check.js. Approved inputs with a proposed change in review are named to the model (key and name only, never the proposed text) under CHANGES WAITING FOR REVIEW, so an answer can say a change is waiting. The panel says "Sent to review" only after the save went through; if the integrity check blocks it and the person cancels, the proposal stays unsent. The words and never-say checks treat a banned term alone inside double quotation marks as a mention (a note), not a use; a warning written without quotation marks ("Do not use the term revenue leakage") still fails, and a quoted line that holds the term (a draft headline) still fails.
- The patches in `scripts/proto_patches.js` marked `screen: true` route the prototype's panel to this route, pass the chosen mode, show sources, outside thinking and rule results under each answer, and say "Sent to review" only after the save went through.

## Open product question: what the modules are now that Ask Robinson works
On Dec 22 the user asked a campaign of Ask Robinson (outside mode) and it produced one. Working position, not decided: the Social module's Start, Brief and Plan steps (10 campaign types with timing rules, in the prototype) mostly generate, so Ask Robinson can replace them; what a chat answer cannot do is hold state (pieces, dates, status), gate approval per piece with the rule check stored on each piece, render the feed preview and graphic editor, show cited benchmarks (outside mode has no web search and bans statistics), or export. Likely module scope: Make, Review and an approved export, with web search as the gate for evidence checks. Risk to keep in view: a campaign that stays in chat can be copied out with no per-piece approval.

Agreed with the user on Dec 22: there are two kinds of module. Production modules (Social, Product Marketing) produce deliverables and need one shared work-piece record (content or design, entries cited, rule-check result, status draft / in review / approved / exported); Ask Robinson generates, the module designs, reviews and exports, a person approves. Intelligence modules (Competition, Performance) produce findings: a finding is promoted into the harness through the existing propose, check and approve flow (the catalog already has a competitor category). Competition needs web search first; Performance needs connections to the client's ad and analytics data, which nothing built so far touches. Proposed order (not decided): work-piece record and Social, then web search, then Competition, then Performance. Brand RX is undefined here beyond its placeholder.

## Work-piece workflow (agreed with the user, Dec 22; build starting)
Start in Ask Robinson, then move into the module: (1) Ask in Harness and outside mode; (2) Robinson answers with a plan and draft posts, cited, outside thinking labeled, rule check shown; (3) Save as draft turns each kept post into a piece under a campaign; (4) Make: edit or ask Robinson to rewrite, every edit re-runs the rule check (graphic design comes later); (5) Review: the reviewer sees the text, cited entries and check results, then approves or requests changes with a note, and changes send the piece back to Make; (6) Launch: approved pieces are exported or copied out, and later placed on the calendar. The unit of work is a campaign of pieces. Expected users: the owner and one other approver; any member can approve today because member roles are not enforced, and the approval records who did it. First slice: text-only social posts, server-side, with gates (a failed rule needs a typed reason to go to review; editing returns a piece to draft; only a signed-in person approves; export only when approved). Not yet decided: how one long answer is split into separate pieces.

Build state: step 1 of the build is the server side (`src/pieces.js`, 11 tests in `test/pieces.test.js`, the approval-gate test checked by removing the gate), committed, not deployed. Next: the Save as draft button on an Ask Robinson answer, then the pieces list and review screen as prototype patches, then export in the UI.

## The Brief (design, Dec 22; nothing built yet)
Why: the value of Robinson is the governed structure that comes out of the harness, so the first output must not be a module's side effect. The brief is the vehicle between the harness and the production modules.
Agreed with the user:
- A brief is where human judgment and governance happen: people decide and set the rules, AI manages the backend (conflicts, drift, governance checks) and may propose, flag and check but not change a decision. It binds production to strategy, meaning the brief names which strategic entries it uses, by reference.
- It has two readers and one record: humans (a plain-language digest, plus a polished shareable artifact for human-to-human use) and production modules (an AI-ready spec of typed fields, entries relied on, rules and testable acceptance criteria). The fields are the source and the prose is rendered from them.
- The harness stays the home of approved, outward-facing brand truth. It does not take internal-only information. Internal-only information lives in the brief, attached to an internal asset and tagged by visibility, flowing one way (public may feed internal, never the reverse).
Proposed, not yet agreed: call the artifact a Brief (one noun, one approval; "campaign" stays a type label); a brief holds a shared strategy core plus an asset list, each asset with its own audience and visibility, rule scope, plan, reviewer and acceptance criteria, with each deliverable approved individually; approving a brief approves the strategy and what will be made, and a changed brief re-opens and marks pieces approved against the old version as out of date; the shareable view is a stamped snapshot (approved by, date, version) that can show it has been superseded, and omits internal sections; run the conflict check on internal inputs against the harness; split an asset into its own brief when its approver or timeline diverges.
Open: the first output to ship (brand context pack versus brief); whether the first user's consumer is their own AI tools or enterprise systems; extraction of source documents as the way data gets in. Gaps found in what is built: the piece check applies every rule to every piece and ignores the "Applies to" scoping on harness entries; piece types are limited to social post, landing page, ad, deck and customer story; member roles are not enforced, which must change before anyone outside the company gets a login. Measure of success to track: first-pass approval rate of pieces (changes requested are already logged).

## Deployed versions (production, newest first)
Each promotion is a READY preview of the commit. Details of each change are in its commit message.
- `36ae2c7` Outside mode declines off-topic questions; judged rules that say they do not apply are dropped (production since Dec 22, `dpl_3XTHNpFbLTkGMCpu8eEkCTfQMH4o`; 8 questions re-run on Brindle).
- `6368dfa` Ask Robinson harness and outside mode (production since Dec 22, deployment `dpl_CHSUdFWqyui4H9kPTS7NXLBGv9WG`, aliased to robinson-sigma.vercel.app; 8 live questions run, see `README.md`).
- `adcf654` Shared Period, source, link and date lines no longer count as a copy of the claim.
- `618ea5b` Approved inputs with a change in review are named to Ask Robinson (`ask_v2`); the panel no longer says "Sent to review" when the check blocked the proposal.
- `7322f50` A banned term quoted alone in an answer is a note, not a failure.
- `4ffd1ce` Ask Robinson v1 (harness only, `ask_v1`).
- `b098acf` and earlier: built-for rule, first-save gate, edit flow and held list entries, roles and client creation, hosted prototype.
