# Esmar TMS UI-2 plan

**Status:** plan only; no application code until Herman approves this plan and answers the open questions in section 6. Synthetic build data only.

> Planned by Kimi CLI (K3.1 Pro, thinking high; session `session_99caa687-570f-4df7-8ca1-6bec802de83e`, verified in the session log) from a code-only kit of main `2ae051d` plus the shipped UI-1, BE-1/clean-up 2, draft PR #4 at `4cad7b0`, and workspace rule 15. Lightly reviewed by Tommy (the plan is already filed on this draft PR for Herman's OK; coding still waits). **No application code in this PR.**

## 1. **Status and basis**

- **Plan only.** No application code, schema change, deployment or data change until Herman approves this plan and answers section 6.
- This document is the plan on record (`docs/web-ui-2-plan.md` and the draft PR description), satisfying rule 15o.
- Basis: main `2ae051d8ee4396d77c5415f7f09c9b994e7bf7f8` (PR #8 merge), the shipped UI-1, BE-1, clean-up 2, and draft PR #4 decisions that still apply.
- Max’s current UI-2 instruction narrows the earlier UI-2 split to the BE-1 operational screens; this plan does not restore UI-3 through UI-8.
- The stack remains **Vite + vanilla TypeScript + `supabase-js` in `web/`**, publishing only `web/dist`.
- Dennis’s three rules remain binding: roles choose screens while RLS/grants/triggers guard data; no secrets in `web/`; the Hermes `load_value_zar` issue remains a separate go-live must-fix.
- Only the existing public build values are used. No new secrets, credentials, service-role access, real customer/staff data or database URL.
- Existing login, reset, routing, headers, money display, deliver/cancel confirmation pop-ups and 30-minute idle logout stay as shipped.
- No database or schema change belongs to this PR.

## 2. **Scope**

UI-2 adds:

- Read display of all BE-1 load and leg fields for Finance, Administration, Operations and Management.
- Editing of those fields by Operations and Management on existing open loads and legs.
- Transporter-filtered driver selection for a leg.
- Milestone listing for all four office roles, and add/edit for Operations and Management while both parents are open.
- Exact server-refusal display, zero-row handling, safe text rendering, server re-reads and responsive/keyboard-accessible forms.

Deliberately excluded:

- Load or leg creation, load activation and financial entry unless Herman explicitly changes scope in section 6.
- Editing other existing load/leg fields, including money, status, vehicle, transporter, customer or delivery date.
- Management locked-row edit-with-reason and GIT overrides (UI-3).
- Customer, transporter, truck or driver CRUD; compliance, approvals, user administration and audit screens (UI-4 through UI-8).
- Milestone deletion, reordering rules, transition validation or a Management locked-parent exception.
- POD completion, margins, exports, Hermes, Winfreight copy, DNS changes, go-live and real data.
- New routes where the existing loads list and load detail can carry the work.

## 3. **Screens**

### Loads list — extend minimally

- Keep `/loads`, its existing columns, Open action, close actions and money formatting unchanged.
- Do not add the long operational fields to this table; Open leads to the existing detail route.
- Add no Create Load or activation button.
- All four office roles retain read access; only Operations and Management see the existing close actions on open rows.

### Load detail — operational fields

- Extend `/loads/<uuid>` with an “Operational details” section containing:
  `customer_reference`, `customer_request_details`, `commercial_requirements`, `depot`, `controller`,
  `loadcon_sent_to_transporter_at` and `loadcon_sent_to_customer_at`.
- Finance and Administration see read-only values. Operations and Management get Edit only while the load is open.
- A delivered/cancelled load remains readable but has no UI-2 edit form, including for Management; locked-row editing belongs to UI-3.
- Customer reference, depot and controller use single-line inputs; request details and commercial requirements use textareas.
- Edit opens one form with Save and Cancel. Save updates only the seven BE-1 columns by load id, disables duplicate submission and then re-reads the server row.
- Cancel discards the unsaved form and writes nothing. No optimistic success state is shown.

### Leg details and driver selection

- Keep all legs on the same load-detail route. Present each existing leg summary with its current close actions, plus loading address, offloading address, driver and milestones.
- Operations and Management can edit `loading_address`, `offloading_address` and `driver_id` only when both the leg and its load are open.
- The leg form updates only those three columns by leg id; it cannot change the leg’s parent, transporter, vehicle, status or delivery date.
- Read the leg’s `transporter_id` and query permitted `transporter_drivers` rows grouped by that transporter, rather than offering one global driver list.
- Options show the driver’s full name and licence number when present, with the UUID only as the submitted value.
- Include “No driver” to clear `driver_id`. A leg without a transporter offers no drivers.
- A failed driver read is shown as a read failure, not misrepresented as an empty pick list.
- If a stale submission names a driver of another transporter, show the database refusal unchanged; the pick list is convenience, not the guard.
- No driver add/edit/delete controls appear in UI-2.

### Text, nulls and timestamps

- Every BE-1 text input and milestone comment carries a visible “Up to 200 characters” hint.
- Do not silently trim, truncate or substitute a client-side rule for `a01_be1_text`; submit the entered text and let the database normalise or refuse it.
- Blank or invisible-only text therefore comes back as NULL after the server re-read; read-only null text shows a dash.
- A text longer than 200 characters after the database trim shows the server’s refusal unchanged near the attempted form, with the attempted input retained for correction.
- Nullable loadcon-sent fields use optional `datetime-local` inputs; clearing one sends NULL and its read display says “Not sent”.
- Milestone `occurred_at` is required and defaults to the current local date/time on a new form.
- A changed `datetime-local` value is interpreted in the browser’s local zone and sent as an ISO timestamp; labels/display include the applicable zone or offset.
- An unchanged timestamp is sent back as its original server ISO value, avoiding accidental precision loss from the control.
- Invalid or incomplete entered dates are not submitted. Saved values are always re-read rather than inferred locally.

### Milestones on each leg

- List each milestone’s type, occurred time, optional comment and server-created timestamp.
- Display by `occurred_at`, with `created_at` and id as stable tie-breakers; this is presentation order only, not a business sequence.
- Allow repeated types, including multiple `border_post` rows, and allow an earlier event to be entered later.
- Add uses one inline form with the six fixed types: `loading`, `loaded`, `in_transit`, `border_post`, `offloading`, `offloaded`.
- Add inserts only `leg_id`, `milestone_type`, `occurred_at` and `comment`; the server owns `id`, `created_by` and `created_at`.
- Edit prefills and updates only `milestone_type`, `occurred_at` and `comment` by milestone id.
- Edit cannot move the milestone to another leg or alter its creator/creation timestamp.
- Finance and Administration see the list without Add/Edit. Operations and Management see them only while both parents are open.
- There is no Delete button and no locked-parent edit-with-reason path.
- Add/edit success is confirmed by the returned row and a fresh read of the timeline.

### Refusals and write results

- Reuse `messageFor`: show `error.message` unchanged in a nearby `role="alert"` element.
- This explicitly covers the 200-character cap, wrong-transporter driver, delivered/cancelled parent and clean-up-2 “being closed” refusal.
- Do not invent friendlier replacements, automatically retry a milestone write or hide a second deadlock error.
- Any update/insert returning no row shows exactly **“No change was saved.”**, never success.
- Render all operational text, driver data, comments and errors through safe DOM/text APIs, never as HTML.

## 4. **Role matrix**

“Write (open)” means the form is available only while the relevant load/leg and parent load are open. Read access remains after closure.

| BE-1 capability | Finance | Administration | Operations | Management |
|---|---|---|---|---|
| Load text: reference, request, commercial, depot, controller | Read | Read | Write (open) | Write (open) |
| Loadcon-sent timestamps | Read | Read | Write (open) | Write (open) |
| Leg loading/offloading addresses | Read | Read | Write (open) | Write (open) |
| Leg driver and filtered driver list | Read | Read | Write (open) | Write (open) |
| Milestone list | Read | Read | Read | Read |
| Milestone add | Hidden | Hidden | Write (open) | Write (open) |
| Milestone edit | Hidden | Hidden | Write (open) | Write (open) |
| Milestone delete | Hidden | Hidden | Hidden | Hidden |

- Hidden controls are only a presentation choice; existing RLS, grants and triggers remain authoritative.
- Management’s database ability to edit locked load/leg rows with a reason is intentionally not exposed until UI-3.
- Hermes, customer and transporter roles still receive no UI, navigation or business-data requests; inactive users and users without a usable `app_users` row retain the no-access screen.

## 5. **Tests-first list**

Write the new tests before implementation and preserve every existing UI-1 test.

### Vitest

- API reads select every BE-1 column, leg `transporter_id`, milestone fields and driver labels while retaining `load_value_zar::text`.
- Load/leg write payloads contain only their permitted BE-1 fields; milestone payloads exclude server-owned and immutable fields.
- Role/lock predicates show edit controls only to Operations and Management on open parents, never to Finance/Administration or on locked rows.
- Blank text follows the server round-trip to NULL; 200-character text is not truncated and a 201-character refusal remains byte-for-byte unchanged.
- Timestamp helpers cover NULL, explicit offsets, unchanged-ISO round trips, invalid input and changed local times without silent precision loss.
- Driver queries/options are restricted to each leg’s transporter; clearing and replacing a driver produce the correct UUID/NULL payload.
- Milestone forms accept all six types, repeated types and out-of-order occurrence times, with no client sequence validation.
- Successful writes require a returned row and trigger re-read; zero-row results produce “No change was saved.”
- Locked-parent, “being closed”, driver-mismatch and cap errors pass through unchanged; duplicate submissions are disabled.
- XSS-like operational text, addresses, driver labels, comments and server errors render as text.
- Money paths remain unchanged: amounts stay strings, `formatZar` stays display-only, excess decimals show a dash, and `no-js-rounding.test.ts` keeps its no-allow-list scan over every `web/src` file.

### Mocked Playwright

- All four roles see the new read values; only Operations/Management can open open-row forms, and closed-row controls stay hidden.
- Load and leg edits send the exact payload and display the mocked server-normalised values after re-read.
- Driver options exclude another transporter’s drivers; clear/replace works and a forced wrong-transporter response is displayed unchanged.
- Milestone list, add, edit, repeated types, optional comments and absent delete controls work through mocked POST/PATCH/GET flows.
- Cap, locked-parent, “being closed”, driver and zero-row responses appear beside the correct form without false success.
- Cancel writes nothing; Save cannot double-submit; failed forms retain entered values.
- Existing close wording, close/reload, session-swap, logout, idle, reset, no-access, money and phone tests remain green.
- New forms have labels, keyboard access, visible focus, usable error announcements and phone/tablet/desktop layouts.

### Live preview/build-project e2e and regression checks

- Extend the synthetic, idempotent seed with open/closed BE-1 scenarios, drivers of two transporters and milestone fixtures; run `scripts/test-seed.sh`.
- Using the existing environment-supplied synthetic users, prove all-role reads, Operations and Management edits, Finance/Administration read-only views and persistence after reload.
- Prove matching-driver assignment, loadcon timestamps, milestone add/edit, 200/201-character behaviour and locked-row read-only presentation against the build project.
- Missing credentials skip tests; no credential appears in source, logs, screenshots, videos or traces.
- Run `npm test`, `npm run e2e:mocked`, `npm run build`, `npm run check:secrets`, the preview-based `npm run e2e`, and the existing root `scripts/test.sh` including its concurrency coverage.
- No browser race test replaces the existing SQL proof for clean-up-2; the UI test verifies that its returned message is shown unchanged.

## 6. **Open questions for Herman**

1. **Load/leg create:** Should this UI-2 remain edit-only for existing loads and legs, or must it also create draft loads and legs? The proposed plan excludes creation.
2. **Load activation:** Should activation remain outside UI-2, or must an activation action be added? The proposed plan excludes it.
3. **Financial entry:** Should `leg_financials` entry remain outside UI-2, or must it be restored from the earlier PR #4 split? The proposed plan excludes it and adds no money inputs.

**The plan is not approved for coding until Herman approves it and answers all three questions.**
