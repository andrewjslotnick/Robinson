Logic modules extracted from the v4 page. Each is a pure function module with no page code, and each loads in Node.

- schema.js (RobSchema): tag types, statuses, scope, validation rules
- records.js (RobRecords): converts between entries and records, reconciles edits
- migrate.js (RobMigrate): one-time migration of older entries to records
- check.js (RobCheck): the entry check (same words, number change, known names); same file as code/check.js
- freshness.js (Freshness): review dates, approval rules, readiness and health checks

Quick test on the exported data (run from the folder root):
node -e "const S=require('./v4_logic/schema.js');const r=require('./grain_house_data/records.json').map(d=>d.data);console.log(S.validate(r).length)"
