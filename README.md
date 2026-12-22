# Robinson: start a fresh build in Claude Code

> Status: the build described below is under way in `app/` and live at https://robinson-sigma.vercel.app. Current state, setup, deploy steps and known gaps are in `app/README.md`; design notes are in `app/REBUILD_PLAN.md`. The rest of this file is the original handoff and is kept as written.

## Decision
Build Robinson as a new project in Claude Code, seeded with the Grain House data. Use the v4 page as the specification and port its logic modules. Do not try to run v4 itself. It is one 446 KB file written for Claude's artifact environment (its storage, AI calls and file uploads exist only there).

## First job
Make the harness integrity check work, because beta users will test that promise first. Tests showed the existing code check catches 6 of 40 seeded conflicts (11 with a one-line fix) and a model check on a shortlist catches 40 of 40 with no false flags on 20 clean entries. See "Test results" below and `results/results_v2.csv`.

## Build order
1. New project (web app plus a small server). Pick storage that supports one separate workspace per client.
2. Load `grain_house_data/` as seed data. Port `v4_logic/` modules and their tests.
3. Port the integrity check: `code/check.js`, the same-input fix (`sameKeyOk`), then the model check from `code/semantic_check_prompt.md` and `code/shortlist.py`. Run it at three triggers: submit for approval, retire (restated-fact case), source upload. The code check runs first. The model never edits or approves.
4. Turn `data/test_cases.json` into an automated suite and report catch and false-flag rates by case type. Write 20 harder cases without looking at the checker, then rerun on the model tier you ship.
5. Add per-client separation, sign-in, and a log of every model call (input, output, model, prompt version).
6. Rebuild the interface from `ui_reference/robinson_v4_index.html`. Its AI prompts (source extraction, Ask Robinson, social module) are inside that file. Search for "Return only JSON".
7. Deploy (Vercel is connected to Andrew's account).

## Test results (60 cases: 40 seeded conflicts, 20 clean entries, Grain House data)
| Check | Conflicts caught | Clean wrongly flagged |
|---|---|---|
| Existing code check, as built | 6 of 40 | 0 of 20 |
| Existing code check with same-input fix | 11 of 40 | 0 of 20 |
| Model check on a shortlist | 40 of 40 | 0 of 20 |

Why the code check misses: it matches wording and numbers only, and it skips every stored entry under the same input as the new text. The module already has a `sameKeyOk` option that removes the skip; the page never sets it.

Caveats. One author wrote the cases and labels, and the checks were scored by the same model family, so 40 of 40 is a ceiling. The shortlist always includes same-input entries, so a fully reworded wrong-field entry that shares no words with its target could be missed. Dates reach the model as structured fields (`source_date`, `approvedAt`, `reviewDate`), so intake must store a source date and a period on every entry. Review-date expiry stays a plain date comparison in code.

## Data in this folder
- `grain_house_data/` all Grain House collections from the main v4 artifact: clients, sources (metadata only), offerings, records (181), entries (64), log (217), calendar, backups. Each file is an array of {id, data, version, updatedAt}.
- `data/harness_records.json` and `data/test_cases.json` the 177-record test copy the tests were scored on, and the 60 labeled cases. The main export has 181 records, so rerun the suite against it.
- Not exported: the original source PDFs and their extracted text (re-upload the originals; the metadata is in `sources.json`), the 56 icon, logo and image assets, and the fake demo client Brindle Health.

## Known data issues
- One entry says 65% of CMOs lack the resources to deliver their 2026 strategy (approved Dec 15). Three others say 54%, one citing Gartner (approved Dec 9 to 14). Resolve before demos.
- The v4 schema check reports 18 rule violations and the entry scan 25 findings on the main export. Treat them as seed-data cleanup, and check which are real.
- Rebuilding entries from records gives 58 entries against 64 stored. Find out why before relying on the round trip.

## Files
- `code/` check.js, run_code_check.js, shortlist.py, semantic_check_prompt.md
- `v4_logic/` schema, records, migrate, check, freshness modules
- `data/`, `grain_house_data/`, `results/results_v2.csv`, `ui_reference/robinson_v4_index.html`
