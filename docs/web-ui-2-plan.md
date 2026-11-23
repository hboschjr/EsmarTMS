# Esmar TMS UI-2 plan — revised

**Status:** plan only; this PR still contains no application code. Synthetic build data only. Phase 2 confirmation is on record in section 6. Coding of UI-2A is in PR #10.

> Revised by Kimi CLI (K3.1 Pro, thinking high; session `session_2c7e9582-49fa-4b0e-91d3-2ea93a56ccfb`, verified in the session log) from a code-only kit of main `2ae051d` plus the shipped UI-1, BE-1/clean-up 2, draft PR #4, the previous PR #9 plan at `ff714b2`, and Herman’s 23 Nov 2026 18:45 SAST answers (card t64s272). Lightly reviewed by Tommy (verbatim answers, typo). **No application code in this PR.**

**Status:** plan only. This replaces plan `ff714b2`. This PR still has no application code, schema change, deployment or data change. Phase 2 confirmation is on record in section 6; coding of UI-2A is in PR #10.

## 1. Status and basis

- Herman’s own reply, 23 Nov 2026 18:45 SAST, in Tommy’s DM on card `t64s272`, step 4 (“OK, start UI-2”), is the Phase 2 confirmation. Herman confirmed the same directly to Dennis at 22:09 SAST on 23 Nov 2026.
- This document is the revised plan on record for `docs/web-ui-2-plan.md` and draft PR #9, satisfying rule 15o.
- Basis: main `2ae051d8ee4396d77c5415f7f09c9b994e7bf7f8`, shipped UI-1, merged BE-1 and clean-up 2, applicable PR #4 decisions, and Herman’s four answers in section 6.
- The previous edit-only limitation and its three open questions are replaced by the create, activation and financial-entry scope below.
- UI-3 through UI-8 remain separate; this revision does not reopen their scope.
- The stack remains Vite, vanilla TypeScript and `supabase-js` in `web/`; Cloudflare publishes only `web/dist`.
- Dennis’s rules remain binding: roles choose screens while RLS, grants and triggers guard data; no secrets in `web/`; Hermes’s `load_value_zar` access remains a separate go-live must-fix.
- Only existing public build values are used. No service-role access, database URL, real customer/staff data or credentials enter source, artefacts or logs.
- Existing UI-1 login, reset, routing, headers, close/cancel confirmations, money display and 30-minute idle logout remain unchanged.
- The current activation guards, financial RLS and money rules were checked in `20261122101600_pr3_review_r8.sql`, `20261123100000_cleanup1.sql`, `20261121090300_rls.sql` and `docs/money.md`.
- **No database or RLS change is needed.** The UI PR contains no migration and never edits a merged migration.

## 2. Scope

UI-2 now adds:

- Creation of draft LC and ML loads by Operations and Management.
- Addition of legs, including initial transporter, vehicle, delivery date, addresses and driver.
- Activation of a draft load through the existing database transition to `active`.
- Entry, editing, locking and unlocking of `leg_financials` exactly as current RLS permits.
- Read display of all BE-1 load and leg fields for Finance, Administration, Operations and Management.
- Editing of BE-1 operational fields by Operations and Management while the relevant parents are open.
- Transporter-filtered vehicle and driver pick-lists.
- Milestone listing for all four office roles and add/edit for Operations and Management while both parents are open.
- Exact server-refusal display, zero-row handling, safe rendering, duplicate-submit protection and server re-reads.

Deliberately excluded:

- UI-3 through UI-8, including Management locked-row edit-with-reason and GIT override UI.
- Customer, transporter, truck or driver CRUD; their existing rows are pick-list sources only.
- General editing of existing non-BE-1 load/leg fields; creation sets initial values, while activation and shipped UI-1 closure are the only status actions.
- Milestone deletion, reordering rules, transition validation and locked-parent exceptions.
- POD completion, margins, exports, Hermes, Winfreight copy, compliance, approvals, user administration and audit screens.
- Go-live, DNS changes, real data and schema edits to merged migrations.
- New routes where `/loads` and `/loads/<uuid>` can carry the work.

## 3. Screens

### Loads list and draft creation

- Keep `/loads`, its columns, Open action, close actions and `formatZar` display unchanged.
- Add **Create load** for Operations and Management only; Finance and Administration retain read-only lists.
- The form selects kind `LC` or `ML`, an existing customer, optional notes, load value and the seven BE-1 load fields.
- Customer options come from existing `customers` rows; there is no free-text customer creation or customer CRUD.
- Load value uses a text input and is submitted as the entered decimal string; blank submits NULL. It is never converted to a JavaScript number.
- Insert only client-owned fields. Do not send `id`, `loadcon`, `status`, `created_by` or `created_at`.
- The database issues the immutable loadcon and forces `status = 'draft'`, even if another status is requested.
- Kind and loadcon are absent from subsequent edit forms because the database makes both immutable.
- On success, require the returned row, re-read it and open its existing detail route. A failed later leg insert leaves the already-created load as a draft; no cross-request transaction is pretended.

### Load detail and BE-1 operational fields

- Extend `/loads/<uuid>` with `customer_reference`, `customer_request_details`, `commercial_requirements`, `depot`, `controller`, `loadcon_sent_to_transporter_at` and `loadcon_sent_to_customer_at`.
- Finance and Administration see read-only values. Operations and Management get Edit only while the load is open.
- Delivered/cancelled loads remain readable without a UI-2 edit form, including for Management.
- Reference, depot and controller use single-line inputs; request details and commercial requirements use textareas.
- One edit form updates only those seven columns by load id, then re-reads the server row.
- Cancel discards the unsaved form and writes nothing; no optimistic success is shown.

### Legs, pick-lists and driver selection

- Keep all legs on the load-detail route with their shipped close actions.
- Operations and Management see **Add leg** while the load is open; the server remains authoritative for active-load and LC restrictions.
- Add submits `load_id`, a positive integer `seq`, optional transporter/vehicle/delivery date, both BE-1 addresses and optional driver; status remains server-defaulted.
- Default `seq` to the next visible sequence without renumbering; a concurrent duplicate shows the server refusal unchanged.
- Transporter and vehicle options come from existing rows. Vehicles are filtered by the selected transporter.
- Changing transporter clears stale vehicle and driver selections; failed pick-list reads are errors, not empty lists.
- Draft legs may be saved incomplete so activation can report what is missing. Active-load inserts still pass through the existing GIT guards.
- An active LC second-leg attempt surfaces exactly `activation refused: an activated LC does not get another leg`.
- Existing-leg edit remains limited to `loading_address`, `offloading_address` and `driver_id`, only while leg and load are open.
- Driver options are restricted to the leg’s transporter and show full name plus licence number when present; only the UUID is submitted.
- Include **No driver** to clear `driver_id`; a leg without a transporter offers no drivers.
- Wrong-transporter driver or vehicle submissions show the database refusal unchanged; pick-lists are convenience, not security.

### Activation

- Show **Activate** only to Operations and Management on a draft load.
- The action updates only `status` to `active` by load id, disables duplicate submission and re-reads the load and legs.
- No client-side leg-count or GIT approval replaces the database checks, and no GIT override link is added.
- Display every refusal’s `error.message` unchanged beside the action, including:
  - `activation refused: an LC needs exactly 1 leg, this load has %`
  - `activation refused: an ML needs at least 2 legs, this load has %`
  - `activation refused: leg % needs a transporter, a vehicle and a delivery date`
  - `GIT: missing load value`
  - `GIT: missing policy`
  - `GIT: invalid cover limit`
  - `GIT: policy expired`
  - `GIT: expires before delivery`
  - `GIT: load value exceeds cover`
- These `%` placeholders above describe server templates; the browser displays the actual returned numbers and text verbatim.

### Financial entry on each leg

- Put one financial section on each leg rather than adding a separate financial route.
- Finance and Management read every financial row; Operations reads only rows where `entered_by` is the caller; Administration receives no financial section or requests.
- An empty Operations read does not prove that no row exists: another user’s row is invisible. An insert conflict or other refusal is shown unchanged.
- Add/Edit contains required `customer_rate_share`, `customer_currency`, `transporter_cost`, `cost_currency`, plus `usd_zar_rate`, `rate_date` and optional `rate_source`.
- Currencies are limited to the existing `ZAR`/`USD` choices. If either is USD, the database requires a positive rate and rate date.
- Amounts and the USD/ZAR rate travel as strings. The rate is not money and is not rounded by `round_zar`; the browser performs no conversion or margin arithmetic.
- Insert sends `leg_id` and business fields only. The server stamps `entered_by` and forces a new row unlocked.
- Update changes business fields by `leg_id`; it cannot reassign the leg or creator.
- Finance and Management get separate Lock/Unlock actions. Lock supplies `locked_at`; the server stamps `locked_by`. Unlock clears both fields.
- Finance and Management may still edit locked rows, as current RLS permits. Operations may edit only its own unlocked rows and gets no lock controls.
- Financial rules remain independent of load/leg delivery or cancellation; do not incorrectly hide them merely because a parent is closed.
- There is no Delete control and no client-side margin display or calculation.

### Text, timestamps and milestones

- BE-1 text inputs and milestone comments show **Up to 200 characters**; the UI does not silently trim, truncate or substitute its own rule.
- Submit entered text and let the database normalise or refuse it. Blank/invisible-only text returns as NULL and displays as a dash.
- Nullable loadcon-sent fields use optional `datetime-local` inputs; clearing sends NULL and read display says **Not sent**.
- New milestone `occurred_at` defaults to current local date/time; changed local values become ISO timestamps with the applicable zone/offset shown.
- Unchanged timestamps retain their original server ISO value; invalid or incomplete dates are not submitted.
- List milestone type, occurred time, optional comment and creation timestamp, ordered for presentation by `occurred_at`, then `created_at` and id.
- Support all six types, repeated types and out-of-order events without client sequence validation.
- Add inserts only `leg_id`, `milestone_type`, `occurred_at` and `comment`; Edit updates only the latter three by milestone id.
- Finance and Administration get no Add/Edit controls. Nobody gets Delete or a locked-parent exception.
- Successful add/edit requires the returned row and a fresh timeline read.

### Shared write behaviour

- Reuse `messageFor`: server `error.message` is shown unchanged in a nearby `role="alert"` element.
- Any insert/update returning no row shows exactly **No change was saved.** and never success.
- Do not automatically retry activation, financial or milestone writes, or hide a second deadlock error.
- Render all entered text, pick-list labels, comments and errors through safe DOM/text APIs, never as HTML.

## 4. Role matrix

“Open” means the relevant leg and load are neither delivered nor cancelled. Hidden controls are presentation only; existing RLS, grants and triggers remain authoritative.

| Capability | Finance | Administration | Operations | Management |
|---|---|---|---|---|
| Load create | Hidden | Hidden | Create draft | Create draft |
| Leg create/add | Hidden | Hidden | Add on open load | Add on open load |
| Activation | Hidden | Hidden | Draft → active | Draft → active |
| BE-1 load fields | Read | Read | Edit open | Edit open |
| BE-1 leg addresses/driver | Read | Read | Edit open | Edit open |
| Milestone list | Read | Read | Read | Read |
| Milestone add/edit | Hidden | Hidden | Write open | Write open |
| Financial read | All rows | None | Own entered rows only | All rows |
| Financial insert | Insert | Hidden | Insert; caller stamped | Insert |
| Financial update | Any row, including locked | Hidden | Own unlocked rows only | Any row, including locked |
| Financial lock/unlock | Lock/unlock | Hidden | Hidden | Lock/unlock |
| Financial delete | Hidden | Hidden | Hidden | Hidden |

- Operations attempting to change its own locked row receives the existing refusal, including `refused: the row is locked by finance and may not be changed`.
- Hermes, customer and transporter roles still receive no UI, navigation or business-data requests; inactive/no-profile users retain the no-access screen.
- Existing policies already support this matrix. **No new migration, grant or RLS change belongs to UI-2.**

## 5. Tests-first list and e2e proof

Write failing tests before implementation under rule 15p and preserve every existing UI-1 test.

### Vitest

- Read models select every required field, cast load/financial amounts and USD/ZAR rate to text, and retain stable ids.
- Create/edit/activation/financial/milestone payloads contain only permitted fields and exclude immutable or server-owned fields.
- Role, parent-status, ownership and lock predicates exactly implement the matrix, especially Operations’ own-row financial visibility.
- Amount strings survive unchanged to the request; blank money becomes NULL; no numeric parsing, float arithmetic or browser rounding occurs.
- Server rounding fixtures cover `1.005 → 1.01`, `1.00499 → 1.00`, `400000.125 → 400000.13`, `-0.004 → 0.00` and refused `-0.005`.
- `formatZar` remains display-only, and a read amount with more than two decimals displays a dash.
- USD rules, optional rate source, lock/unlock and locked-row Operations refusal are covered without client currency arithmetic.
- Pick-list filtering clears dependent selections; failed reads remain errors; wrong-transporter and duplicate-sequence responses pass through unchanged.
- Text, timestamp, milestone, XSS, duplicate-submit, re-read and zero-row tests retain all ff714b2 coverage.
- `web/tests/no-js-rounding.test.ts` keeps its no-allow-list scan over every `web/src` file.

### Mocked Playwright

- Prove create LC/ML, forced draft birth, returned-load navigation, add-leg flows and exact payloads.
- Prove activation success, every listed refusal template, no false success and no override UI.
- Exercise all four roles across create/edit/activate, BE-1 fields, milestones and every financial read/insert/update/lock case.
- Exercise Operations’ invisible foreign financial row, own unlocked edit and locked refusal; Finance/Management locked edit and unlock.
- Verify string amounts, server-normalised re-reads, negative refusal, no margin calculation and no deleted-row action.
- Preserve close wording, close/reload, session-swap, logout, idle, reset, no-access, money and phone tests.
- Check labels, keyboard/focus behaviour, error announcements and phone/tablet/desktop layouts.

### Live preview/build-project e2e proof

- Extend `web/e2e/seed.sql` idempotently with synthetic draft/active/closed loads, LC/ML counts, two transporters, drivers, GIT refusal cases and financial ownership/lock fixtures; run `scripts/test-seed.sh`.
- Create and reload one LC with one valid leg and one ML with two valid legs; activate both and prove persisted `active` status and database-issued loadcons.
- Prove LC zero/two-leg and ML one-leg refusals, incomplete-leg refusal and active-LC second-leg refusal with unchanged messages.
- Prove missing value, missing policy, invalid cover, expired policy, expiry-before-delivery and value-over-cover activation refusals.
- Prove Finance/Administration cannot create/edit/activate and Operations/Management changes persist after reload.
- Prove financial inserts/updates for Finance, Management and Operations; Administration none; Operations cannot read another user’s row or update a locked row.
- Prove Finance/Management lock, locked edit and unlock; prove amounts reload as strings and stored rounding/no-negative behaviour comes from Postgres.
- Re-prove BE-1 edits, filtered drivers, 200/201-character handling, nullable timestamps and milestone add/edit/repetition.
- Missing environment credentials skip tests; no credential appears in source, logs, screenshots, videos or traces.
- Run `npm test`, `npm run e2e:mocked`, `npm run build`, `npm run check:secrets`, preview-based `npm run e2e`, and root `scripts/test.sh`, including `tests/concurrency.sh`.
- Browser tests supplement rather than replace SQL activation, money, RLS and concurrency proofs.

## 6. Herman’s answers — old questions closed

Recorded from Herman, **23 Nov 2026, 18:45 SAST, card `t64s272`**:

1. **YES create draft loads and legs.** The old create question is closed; section 3 includes both.
2. **YES activation button.** The old activation question is closed; draft activation and exact refusals are included.
3. **YES leg_financials money entry.** The old financial-entry question is closed; entry, update and lock behaviour follow existing RLS.
4. **OK start UI-2.** This is Herman’s own reply, 23 Nov 2026 18:45 SAST, in Tommy’s DM on card `t64s272`, step 4: “Can Tommy start coding UI-2 with these answers? → OK, start UI-2”. This is the Phase 2 confirmation. Herman confirmed the same directly to Dennis at 22:09 SAST on 23 Nov 2026.

There are no remaining open questions from section 6 of plan `ff714b2`.

## 7. Size, risk and split

- **Estimate: large, roughly 2–3 times the edit-only plan’s implementation and test work.** This is not a small extension of three edit forms.
- Creation adds dependent pick-lists, server-generated identity/status and partial-draft workflows; activation adds the full leg-count/GIT refusal surface.
- Financials add a genuinely different per-user RLS matrix, USD fields, locking and strict decimal-string handling.
- The main regression risks are false success on RLS zero rows, stale dependent selections, optimistic activation, accidental JavaScript money arithmetic and weakening shipped UI-1 behaviour.
- **KISS recommendation: split implementation into two PRs while retaining this one approved plan.**
- **UI-2A — operational workflow:** draft load/leg creation, pick-lists, activation, BE-1 fields, drivers and milestones, with their unit/mocked/live proofs.
- **UI-2B — financials:** per-leg entry/edit, exact ownership rules, lock/unlock, string money/rates and the full financial role/refusal proof.
- UI-2B follows UI-2A so it extends a stable leg-detail screen and receives a focused money/security review.
- Neither PR contains a schema migration. Combining both into one PR is possible, but would create an unnecessarily broad operational, GIT and money review.
