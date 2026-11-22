# PR3: Customer and transporter records / office onboarding

## Plan (Kimi K3.1 Pro, thinking high - rule 15o)

**Specification.** Deliver plan-v3's customer/transporter office-onboarding module: customer organisations, contacts and POD checklist templates; transporter organisations, trucks, drivers, compliance documents and payment schedules. Reuse PR1's human approval and audit frameworks, and add private onboarding-document Storage. Exclude banking, payment release, external logins, expiry alerts, new compliance blocking, POD snapshots and Hermes's PR6 connection. Only new migrations after `20261122090300_review_r1.sql`; existing migrations remain untouched.

### Schema additions

- **customers** - extend. Retain `id`, `name`, `sage_code`, `sage_name`, `created_at`; add `created_by uuid`, `registration_number text`, `vat_number text`, `address text`, and `untrusted boolean not null default false`. Require a nonblank name. A new guard server-stamps `created_by`/`created_at` on authenticated INSERT and restores both on UPDATE.
- **customer_contacts** - new. `id uuid PK default gen_random_uuid()`, `customer_id uuid NOT NULL FK customers`, `full_name text NOT NULL`, `email text`, `phone text`, `job_title text`, `is_primary boolean NOT NULL DEFAULT false`, `untrusted boolean NOT NULL DEFAULT false`, `created_by`, `created_at`. Nonblank name; no delete grant.
- **pod_checklist_items** - new. `id`, `customer_id NOT NULL FK`, `document_type text NOT NULL`, `mandatory boolean NOT NULL DEFAULT true`, `display_order integer NOT NULL CHECK >= 0`, `created_by`, `created_at`; unique `(customer_id, document_type)` and `(customer_id, display_order)`. These are templates only; PR4 copies them to legs.
- **loads** - minimal customer integration. Add nullable `customer_reference`, `customer_request_details`, and `commercial_requirements`; retain existing load RLS and Operations/Management writes. Do not add load workflow or money columns.
- **transporters** - extend. Retain existing status, approval metadata, `payment_schedule`, and confirmation metadata; add `registration_number`, `vat_number`, `address`, `created_by`, `created_at`. Add checks that confirmation user/time are paired and confirmation requires a nonblank schedule. No banking fields.
- **transporter_vehicles** - reuse as "trucks". Retain registration and operational GIT policy/insurer/ZAR-cover/expiry columns; add `git_contingent_expiry date`, `created_by`, `created_at`, and unique `(transporter_id, registration)`. Existing finite, nonnegative cover checks remain unchanged.
- **transporter_drivers** - new. `id`, `transporter_id NOT NULL FK`, `full_name NOT NULL`, `licence_number text`, `licence_expiry date`, `phone text`, `created_by`, `created_at`; unique `(transporter_id, licence_number)` where present. Adding `legs.driver_id` and assignment checks remains with the load/leg work.
- **compliance_documents** - new. `id`, `transporter_id NOT NULL FK`, nullable `vehicle_id` and `driver_id`, `document_type text NOT NULL`, `expiry_date date`, `bucket_id text NOT NULL DEFAULT 'onboarding-documents'`, `object_name text NOT NULL UNIQUE`, `original_filename text`, `uploaded_by uuid`, `uploaded_at timestamptz`, `created_by`, `created_at`.
- **Compliance constraints**: at most one of `vehicle_id`/`driver_id`; composite FKs prove the selected truck/driver belongs to `transporter_id`; exact path check binds `object_name` to the row's transporter and document UUID; uploaded/creation actor and timestamps are server-stamped and frozen. Object reference and ownership fields are immutable; corrections use a new object and row.
- Enable RLS on every new public table, attach `private.audit_row()` to every new table, explicitly grant only SELECT/INSERT/UPDATE to `authenticated`, never DELETE, and revoke PUBLIC/anon access. New SECURITY DEFINER functions use `set search_path = ''`; private trigger functions receive no application EXECUTE grant.

### Access matrix

R/I/U/D = read/insert/update/delete; "-" means denied. Customer, Transporter, no-app_users and anon identities receive nothing.

| Object | Finance | Administration | Operations | Management | Hermes |
| --- | --- | --- | --- | --- | --- |
| `customer_contacts`, `pod_checklist_items`, `transporter_drivers` | R/-/-/- | R/I/U/- | R/-/-/- | R/I/U/- | R/-/-/- |
| `compliance_documents` | R/-/-/- | R/I/U/- | R/-/-/- | R/I/U/- | R/-/-/- |
| Existing customers, vehicles | R/-/-/- | R/I/U/- | R/-/-/- | R/I/U/- | R/-/-/- |
| Existing transporters | R plus final schedule confirmation only | R/I/U/- | R/-/-/- | R/I/U/- | R/-/-/- |
| New load text fields | R | R | R/I/U/- under existing load policies | R/I/U/- | Existing read only |
| Storage onboarding objects | R/-/-/- | R/I/-/- | R/-/-/- | R/I/-/- | R/-/-/- |

Hermes may prepare approval requests but receives no direct onboarding writes, approval decisions, final approval/confirmation, leg_financials, margin, or payment-release capability. Its PR6 allowlisted draft-write functions remain undecided and are not silently introduced here.

### Approval flow

1. Administration/Management captures the transporter as draft, with trucks, drivers, documents and an unconfirmed textual payment schedule; Administration/Management may move it to `pending_approval`.
2. Reuse `transporter_approval` only. Existing PR1 rules allow an active office role or Hermes to prepare a pending request; preparation must leave the transporter unapproved.
3. A different Management user approves/rejects the request. The deciding Management user performs the final status update; the guard stamps `approved_by`/`at` and atomically consumes the single-use request. Hermes, Administration and the requester cannot complete it.
4. Reuse `payment_schedule_confirmation` only. Administration/Management changes the schedule, clearing prior confirmation; a preparer raises the request; a different Finance or Management user decides and performs the final confirmation, which stamps metadata and consumes the request.
5. No additional approval kinds, self-approval, Hermes decision, payment release, or approval-by-upload. Existing request locking, consumed-status protection and one-statement schedule/confirmation protection remain intact.

### Storage design

- Create private bucket `onboarding-documents` (`public = false`); no public object URLs.
- Object name: `transporters/<transporter_uuid>/compliance/<document_uuid>`. Original filenames are metadata only, not ownership evidence.
- Upload the object first, then insert its `compliance_documents` row. INSERT policy requires Administration/Management, the exact folder shape, a UUID filename, and an existing transporter matching the path's UUID.
- SELECT policy requires a matching compliance row and one of Finance/Administration/Operations/Management/Hermes. No UPDATE or DELETE policy, and revoke those object privileges: overwrite/delete is denied; replacement uses another UUID and audited database row.
- Revoke Storage table access from anon/PUBLIC and explicitly leave authenticated only the required object SELECT/INSERT privileges; do not alter platform Storage function ACLs.
- Add local-only `supabase/local/01_storage_stub.sql`: `storage.buckets`, `storage.objects` with `(bucket_id,name)` uniqueness, `storage.foldername()`, `storage.filename()`, RLS, minimal platform-like ACLs and timestamps. Migrations never create the storage schema or helpers.

### Tests to write first

- **P3-01** - schema/integrity: new tables exist with RLS, FKs, checklist ordering/uniqueness, truck/driver ownership, single compliance target, exact object path, nonblank required text, no DELETE grants, and no new money/float columns. Positive controls accept valid ZAR/USD legacy data and expiring/non-expiring documents.
- **P3-02** - onboarding segregation: exercise the full matrix per role; Administration/Management writes succeed, Finance/Operations/Hermes writes fail without changing stored rows, and anon/no-row/future external users read and write nothing. Operations can maintain only the new load request fields through existing load rights.
- **P3-03** - metadata/audit: spoofed customer creator/time is replaced on INSERT and frozen on UPDATE; equivalent checks cover new tables and compliance uploader/time. Every new-table INSERT/UPDATE writes actor, role, old/new data to `audit_log`; ownership/object-reference updates fail.
- **P3-04** - approvals: preparing either request does not approve/confirm anything; Hermes prepares but cannot decide or perform either final step; requester decisions/final steps fail; different Management and Finance/Management positive flows succeed; requests remain single-use; blank-schedule confirmation fails; document upload does not approve a transporter.
- **P3-05** - Storage: bucket is private; valid office upload/read succeeds; wrong role, transporter, folder, filename or spoofed metadata is denied; reads require the database document row; anon/no-row/external identities get nothing; object update/delete fails; replacement creates a distinct object and audit record.
- **P3-C01** - default privileges: execute the corrected README query in the suite and require its `<global>` table/function rows, proving `defaclnamespace = 0` entries are visible.
- **P3-C02** - behavioural replacement for R1-S2c: a two-session reject-versus-final-step race ends with one consistent decision/consumption and no approval of a rejected/pending request; remove the function-source assertion.
- **P3-C03** - R1-M1c coverage: reactivating a cancelled load whose value now exceeds cover is refused; status-only reactivation after policy cover/expiry becomes invalid is refused and preserves the original finished status/value.
- **P3-C04** - customer creation metadata: RED tests for spoofed INSERT values and attempted UPDATE changes by both Administration and Management, checking stored values rather than errors alone.

### Carried-over fixes and reasons

- README's inner join discards global default ACLs because their namespace OID is zero: use left join `pg_namespace` and `coalesce(n.nspname,'<global>')`.
- Source inspection does not prove request locking: replace R1-S2c with the behavioural race above.
- R1-M1c covers only delivered-plus-value-change: add cancelled and status-only reactivation cases without restoring GIT checks on historical edits.
- Correct README wording: ordinary trigger functions run as the invoker; only SECURITY DEFINER functions run with function-owner rights.
- Document that new CHECK constraints validate existing rows by default; no NOT VALID assumption, and deployment must reconcile incompatible existing values first.
- Customer defaults were client-spoofable and UPDATE had no freeze: add `created_by` and the same INSERT stamping/UPDATE restoration used by loads.

### Migration grouping

- `20261122100000_onboarding_records.sql`: existing-table columns, new tables, constraints/indexes, immediate RLS.
- `20261122100100_onboarding_rules.sql`: guards, audit triggers, policies, explicit grants and approval-guard adjustments.
- `20261122100200_onboarding_storage.sql`: private bucket, Storage policies and object ACLs only; valid on real Supabase.
- Separately: local Storage stub and runner loading, P3 tests, README corrections/query, PR description and before/after test records.

### Numbered steps

1. Add synthetic fixtures and all P3/P3-C tests first; record the intended RED run and mark genuine positive controls explicitly.
2. Add onboarding tables/columns/constraints with RLS in the same migration; do not modify prior migrations.
3. Add server-metadata, ownership and immutable-reference guards, audit triggers, policies and explicit grants.
4. Reuse and minimally tighten the two existing approval flows; preserve all PR1/PR2 approval regression tests.
5. Add the local Storage stub, private bucket migration and role/path/database-backed Storage policies.
6. Apply the README/test carried-over fixes, including the behavioural race in the concurrency suite.
7. Run the complete fresh-database suite and upgrade-path check; rerun under the existing locale/timezone variants and prove all 288 prior assertions plus new assertions pass.
8. Validate Storage syntax/behaviour on the real build project only through Tommy after merge and Herman's OK; document rollback and CHECK-validation findings.

### Decisions plan v3 does not specify

1. Minimal organisation fields are registration/VAT/address; contact job title/primary flag and untrusted flags are included, with no strict email/phone validation.
2. Payment schedule remains free text until Esmar defines formats and cut-off rules; no invented recurrence schema or amounts.
3. Bucket/path names and immutable, non-overwriting onboarding objects are proposed above.
4. Hermes direct draft/document writes await PR6's agreed functions; this PR grants only existing reads and request preparation.
5. Finance and Operations may read onboarding metadata/documents; neither can administer them.
6. Compliance expiry is nullable for non-expiring documents. Existing vehicle GIT columns remain authoritative for the current hard block; document rows do not silently renew GIT data.
7. Keep legacy `transporter_vehicles.driver_licence_expiry` for compatibility, but new per-driver licence expiry is authoritative for new records.
8. Checklist document type and display order are unique per customer; snapshot behaviour remains PR4.
9. Existing PR1 "any office role or Hermes may prepare" behaviour is retained; designated decider roles provide the actual segregation.

### Risks

- The local stub cannot prove real Supabase Storage behaviour; real-project verification is mandatory, especially helper semantics and pre-existing ACLs.
- Upload-first can leave inaccessible orphan objects if the document-row insert fails; safe cleanup requires a later controlled service process, not client delete rights.
- Legacy vehicle licence expiry and duplicated GIT document expiry can drift until their deprecation/synchronisation is decided.
- CHECK constraints can block an upgrade on existing rows; test both empty and seeded upgrade paths and report violations rather than bypassing validation.

## Tommy's decisions (for Dennis / Herman)

- D1 Hermes: NO direct access (no SELECT, no write) to the NEW tables (customer_contacts, pod_checklist_items,
  transporter_drivers, compliance_documents) and NO Storage access to the onboarding bucket in this PR. Hermes keeps
  only what it already has (existing reads + preparing approval requests). Its onboarding reads/writes come with
  PR6's allowlisted functions. (Kimi proposed R; tightened because direct Hermes base-table reads are already an
  open PR6 item.)
- D2 No new columns on loads (customer_reference / request details / commercial requirements): that is the
  loads/legs PR (plan v3 PR3). Out of this PR.
- D3 No `untrusted` flags on customers/contacts (they belong to Hermes email intake, PR6).
- D4 Keep Kimi's vehicles additions: git_contingent_expiry (plan v3 GIT field list) and unique
  (transporter_id, registration); transporter_vehicles serves as "trucks" (no rename).
- D5 Finance and Operations: read-only on onboarding metadata AND on onboarding Storage objects; only
  Administration and Management upload/insert/update. No UPDATE/DELETE on Storage objects for anyone.
- D6 Payment schedule stays free text (Kimi decision 2) - no invented formats.
- D7 Delivered lock (Herman 22 Nov 10:22 SAST, with Max and Dennis additions 10:22 SAST; replaces Max's
  10:17 load-only lock). Built in new migrations, enforced by triggers (so it holds for the table owner too):
  * ONE status list in ONE place: `private.locked_statuses()` returns text[] = '{delivered}' and is used for BOTH
    legs and loads, so `cancelled` can be added later by one line once Herman answers. Cancelled loads keep
    today's behaviour.
  * Per-leg lock: once a leg's status is in the list, the leg row cannot be updated, deleted or have its status
    changed - except by Management while the switch is on (below).
  * Closing a load: moving a load to `delivered` sets ALL its legs to `delivered` in the same statement. From then
    on the load row and all its legs are locked, and NO new legs can be added to it (INSERT refused for every role,
    Management included - Tommy's reading of "no new legs", flagged).
  * Management exception, ONE switch: table `private.app_settings` (key text primary key, value boolean; RLS on, no
    policies, no grants) with row `management_can_edit_delivered = true`; function
    `private.management_can_edit_delivered()` reads it (missing row = false, fails closed). Turning it off is an
    UPDATE of that row, no schema change. Hermes and every other role stay blocked whatever the switch says.
  * What Management may do (switch on): UPDATE fields of a delivered leg or delivered load. NOT allowed even for
    Management: DELETE of a delivered leg/load, changing a delivered leg/load back out of `delivered` (reopen), adding
    legs to a delivered load. (Tommy's reading - flagged for Herman.)
  * Written reason (Dennis b): new write-only column `edit_reason text` on loads and legs. A Management edit of a
    delivered row must set it in the same UPDATE (non-blank: at least one letter or digit after removing whitespace
    and the invisible characters of the override-reason rule); otherwise it is refused. The guard writes an
    audit_log row (action `delivered_edit`, actor, actor_role, at, table, record id, old_data, new_data with the
    changed fields, and the reason) and then stores edit_reason as NULL, so every edit needs a fresh reason. On a
    row that is not delivered edit_reason is ignored and stored NULL.
  * GIT on Management edits (Max/Dennis a, c): a Management edit to a delivered leg or load that changes the cargo
    value (loads.load_value_zar), the vehicle, or the leg's delivery date runs the full GIT check against the cover
    that applied ON THE LEG'S DELIVERY DATE, not today's: when a leg becomes delivered the server snapshots onto the
    leg (new server-only, frozen columns) the vehicle's git_policy_number, git_cover_limit_zar and git_expiry at that
    moment. The check: policy number present, snapshot expiry >= the leg's delivery date, cargo value <= snapshot
    cover, fail closed on missing value/policy. If the vehicle is changed (or a leg has no snapshot), the database
    has no policy history, so the new vehicle's CURRENT policy is judged against the leg's delivery date (expiry >=
    delivery date, cover >= value) - flagged for Dennis. If cover is short the edit is refused unless the leg has
    the existing normal Management GIT override (public.git_overrides row, already audited).
  * Policy renewals (Dennis d): vehicles_guard skips closed legs - legs whose own status is in the list as well as
    legs of delivered/cancelled loads (PR2 round 1 rule kept).
  * leg_financials (and PODs later, own table) stay editable after delivery exactly as before.
  * Cargo value (Herman 5): the existing GIT check (private.git_check_leg, called from loads_guard, legs guard and
    vehicles_guard) uses `loads.load_value_zar`, plan v3's "load value" for GIT; the customer rate and transporter
    cost live in leg_financials and are not used. Money field found on loads/legs: only `loads.load_value_zar`
    (cargo value) sits on loads; no POD column exists on loads or legs; legs have no money column. It is NOT
    silently exempted: it is locked with the load and editable only by Management under the rules above.
  * UI (Herman 6): the "Are you sure? This cannot be edited" pop-up before closing a leg/load is a requirement for
    the first screen PR, not this PR.
  * PR2 tests affected: P2-03a (raise above cover on a delivered load) and R1-M1b (downward correction on a delivered
    load after expiry) and R1-M1c (delivered re-activation) are rewritten to the lock: non-Management roles refused;
    Management with a reason is GIT-checked against the cover on the delivery date (R1-M1b's correction succeeds,
    P2-03a's raise above cover is refused without an override); reopen refused.

## Local Storage stub

`supabase/local/01_storage_stub.sql` is a **LOCAL ONLY** imitation of the Supabase Storage platform, and
`scripts/test.sh` applies it right after `supabase/local/00_supabase_stub.sql` - before the migrations.

**Why it is needed.** Plain PostgreSQL has no `storage` schema, no buckets, no objects, no
`storage.foldername()` and no `storage.filename()`. Without an imitation of that part of the platform, the rules
of PR3 that concern the onboarding documents cannot be proved at all: every Storage assertion would be an
error about a missing schema instead of a proof of a rule.

**What the stub imitates.** The schema `storage` with the tables `storage.buckets` and `storage.objects`
(unique `(bucket_id, name)`, owner, metadata, the timestamps of the platform), the helpers
`storage.foldername()` and `storage.filename()` with the behaviour of the platform, RLS on the objects - but
WITHOUT the internal policies of the platform, so that the test proves what the migration of PR3 does and not
what the platform does - and the privileges of the platform in their **worst case**: everything of the schema
`storage` is handed to `anon` and to `authenticated`, so the migration of PR3 is forced to take that access away
again and to grant only what the application needs (the same idea as the schema `public` in
`supabase/local/00_supabase_stub.sql`).

**What it can NOT prove.** The real Supabase project keeps its own policies, its own ACLs and its own helper
semantics. The behaviour of the Storage rules of PR3 has to be verified **on the build project after the merge,
with Herman's OK** - especially the semantics of the helpers and the pre-existing ACLs.

**The storage schema NEVER comes from a migration.** A migration that creates the schema `storage` would be wrong
on a real Supabase project (the schema belongs to the platform there) and it would fight with the platform. The
stub is a test fixture, nothing else.

## Delivered lock

In plain words, because this is the part of PR3 that changes the behaviour of the existing tables.

**The rule.** Once a leg or a load is `delivered`, it is history. It can not be edited, deleted, or moved back to
another status - by anybody. The lock is a trigger, so it holds for the table owner (postgres) too, not only for
the roles of the application.

**One list, one place.** The locked statuses live in `private.locked_statuses()`, which returns `'{delivered}'`
and is used for BOTH the legs and the loads. When Herman answers the question about `cancelled`, that is ONE line
of change. The cancelled loads keep today's behaviour until then.

**Closing a load closes its legs.** Moving a load to `delivered` sets ALL of its legs to `delivered` in the same
statement, and it snapshots onto every leg the GIT policy, the cover and the expiry of the vehicle of that leg.
From that moment the load row and all of its legs are locked, and NO new leg can be added to that load - by ANY
role, Management included. (Tommy's reading of "no new legs" - flagged for Herman.)

**The one exception, and the one switch.** Management may edit the fields of a delivered leg or a delivered load
- but only while the switch is on. The switch is a row in `private.app_settings`
(`key = 'management_can_edit_delivered'`, `value = true` by default); the table has RLS on, no policies and no
grants, so no role of the application can read it or change it - only postgres can, and turning the switch off is
an UPDATE of that row, not a schema change. A missing row means false: the switch fails closed.

**The written reason.** A Management edit of a delivered row has to set the new write-only column `edit_reason`
in the same statement, and the reason has to be real: at least one letter or digit after the whitespace and the
invisible characters are removed. `null`, `''`, a blank and an invisible-only reason are all refused. The guard
writes an audit row with the action `delivered_edit` - the actor, the actor role, the table, the record id, the
old and the new values and the reason - and then stores `edit_reason` as NULL, so every edit needs a fresh reason.
On a row that is not delivered, `edit_reason` is ignored and stored NULL.

**The GIT check still runs, against the day of the delivery.** A Management edit that changes the cargo value
(`loads.load_value_zar`), the vehicle or the delivery date of a delivered leg runs the full GIT check - but
against the cover that applied ON THE DELIVERY DATE, not against the cover of today. That is what the snapshot on
the leg is for: a downward correction after the policy has expired is stored, a raise above the cover of the
delivery date is refused. A raise is only possible with the existing normal Management override
(`public.git_overrides`, which is already audited). If the vehicle is changed, the database has no policy history,
so the CURRENT policy of the new vehicle is judged against the delivery date - flagged for Dennis.

**The cargo value is not exempted.** The GIT check uses `loads.load_value_zar` - the cargo value of the load, the
only money column of the loads and the legs. The customer rate and the transporter cost live in `leg_financials`
and are not used for GIT. The cargo value is locked WITH the load: it is editable only by Management, under the
rules above.

**The renewals still work.** A vehicle whose legs are closed may have its policy renewed - a lower cover, a new
policy number, a later expiry. A closed leg is not re-checked. The `leg_financials` of a delivered leg stay
editable by exactly the roles that may edit them today (Finance, Management and the Operations user that entered
them).

**Hermes is always refused**, with the switch on and with the switch off.

**The UI note (Herman 6).** The confirmation pop-up **"Are you sure? This cannot be edited"** before a leg or a
load is closed is a **requirement for the first screen PR**, not for this PR. It is recorded here so that it is
not forgotten: the database rules of this PR are the ground under that pop-up, and the pop-up itself belongs to
the screen work.

**The PR2 tests that this changes.** `P2-03a` (raise above cover on a delivered load), `R1-M1b` (downward
correction on a delivered load after expiry) and `R1-M1c` (delivered re-activation) are rewritten to the lock:
the other roles are refused, Management with a reason is GIT-checked against the cover of the delivery date
(R1-M1b's correction succeeds, P2-03a's raise is refused without an override) and the reopen is refused.

## Out of scope

Not in this PR, on purpose:

- **Banking details** - no bank account, no branch code, no account holder on a transporter. The payment schedule
  stays free text until Esmar defines the formats and the cut-off rules (D6).
- **Expiry alerts** - no reminder, no notification, no job. The compliance expiry is a nullable date; the alerts
  are a separate decision.
- **Compliance blocking** - no new block on the operations. The existing vehicle GIT columns stay authoritative
  for the hard block that exists today; a document row does not silently renew GIT data.
- **Customer and transporter logins** - no external login, no self-service. The `customer` and `transporter`
  roles of `app_users` stay as they are, with their existing rights (nothing on the new tables).
- **Hermes onboarding functions** - the allowlisted draft-write functions of Hermes belong to **PR6**. Hermes keeps
  its existing reads and the preparation of approval requests, and nothing more (D1).
- **Load customer-reference fields** - `customer_reference`, `customer_request_details` and
  `commercial_requirements` belong to the **loads/legs PR** (D2). This PR adds no column to `loads`.
- **POD snapshot** - the snapshot of the POD of a leg belongs to **PR4**. The `pod_checklist_items` of this PR
  are templates only; PR4 copies them to the legs.

## Status

**Tests first committed, fixes next.** This PR is the RED step: the tests of the onboarding records, of the
Storage objects, of the delivered lock and of the carried-over fixes are written and committed, and the
migrations that make them green are the next step.

Before summary (the run of the tests of this PR against the schema of `main`):

```
SUMMARY: planned=736 passed=460 failed=276
RESULT: FAIL
```

Every assertion of the new groups is RED today, because the tables, the columns, the functions and the Storage
rules of PR3 do not exist yet. The positive controls - the rules that already work - are green, and they stay
green.

| group | file | assertions | ok | not ok |
| --- | --- | --- | --- | --- |
| P3-01 schema/integrity | `tests/13_pr3_schema.sql` | 59 | 7 | 52 |
| P3-02 segregation | `tests/14_pr3_segregation.sql` | 259 | 110 | 149 |
| P3-03 metadata/audit (+P3-C04) | `tests/15_pr3_metadata_audit.sql` | 31 | 1 | 30 |
| P3-04 approvals | `tests/16_pr3_approvals.sql` | 17 | 14 | 3 |
| P3-05 Storage | `tests/17_pr3_storage.sql` | 49 | 32 | 17 |
| P3-06 delivered lock | `tests/18_pr3_delivered_lock.sql` | 24 | 4 | 20 |
| P3-C01 / P3-C03 carried over | `tests/19_pr3_carried_over.sql` | 6 | 6 | 0 |
| P3-C02 the race | `tests/concurrency.sh` | 2 | 2 | 0 |
| the rewritten PR2 assertions | `tests/11`, `tests/12` | 5 | 0 | 5 |
| the rest of PR1 and PR2 | `tests/01` - `tests/10`, `tests/11`, `tests/12`, `tests/concurrency.sh` | 284 | 284 | 0 |

The five rewritten PR2 assertions are `P2-03a`, `P2-03a2`, `R1-M1b`, `R1-M1b2` and `R1-M1c` - they stay RED
until the delivered lock is built.
