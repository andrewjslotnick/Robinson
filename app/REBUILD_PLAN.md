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
