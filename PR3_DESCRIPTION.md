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

## Items, root causes and results

| # | Item | Root cause / reason | Fix (file) | Test(s) | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Customers + contacts | `public.customer_contacts` did not exist, so a customer had no contact; the customer had no registration number, no VAT number and no address | `20261122100000_onboarding_records.sql` (the table, the columns), `20261122100100_onboarding_rules.sql` (the policies, the stamps, the audit trigger) | P3-01, P3-02, P3-03-01..07, P3-03-11 | green |
| 2 | POD checklist templates | `public.pod_checklist_items` did not exist: a customer had no checklist of the documents of a POD, and the order and the document type were not unique | `20261122100000_onboarding_records.sql` (the table, the unique indexes, the check of the order) | P3-01, P3-02, P3-03-08, P3-03-12 | green |
| 3 | Transporters | the transporter had no registration number, no VAT number, no address and no server stamp | `20261122100000_onboarding_records.sql` (the columns), `20261122100100_onboarding_rules.sql` (the stamp) | P3-01, P3-02, P3-03-10, P3-03-14 | green |
| 4 | Trucks (`transporter_vehicles`) | the vehicle had no `git_contingent_expiry` and no server stamp, and the registration was not unique inside the transporter (D4) | `20261122100000_onboarding_records.sql` (the column, the unique index) | P3-01, P3-02 | green |
| 5 | Drivers | `public.transporter_drivers` did not exist, so a transporter had no driver and the licence of a driver was not unique | `20261122100000_onboarding_records.sql` (the table, the partial unique index) | P3-01, P3-02, P3-03-09, P3-03-13 | green |
| 6 | Compliance documents | `public.compliance_documents` did not exist: the object in the bucket had no evidence in the database, the vehicle of another transporter could be named and the ownership fields of a document could be moved | `20261122100000_onboarding_records.sql` (the table, the FKs, the check of the path), `20261122100100_onboarding_rules.sql` (the guard of the integrity, the guard of the ownership) | P3-01, P3-02, P3-03-15..18, P3-03-25..30 | green |
| 7 | Payment schedules + approvals | a payment schedule that holds nothing but whitespace could be confirmed - there was nothing to approve | `20261122100100_onboarding_rules.sql` (`private.transporters_payment_schedule_guard()`) | P3-04n, R1-2, R1-S3b/c, R3-7/9 | green |
| 8 | Storage | there was no bucket, no policy on `storage.objects` and the platform handed the storage tables to `anon` and to `authenticated` with EVERY privilege | `20261122100200_onboarding_storage.sql` (the bucket, the policies, the removal of the privileges, the trigger of the immutability) | P3-05a..at | green |
| 9 | The leg lock (D7) | a leg whose status is `delivered` could be updated, deleted and reopened by every role, the owner of the table included | `20261122100300_delivered_lock.sql` (`private.legs_delivered_lock()`, `private.legs_no_new_leg()`) | P3-06a..d, P3-06j | green |
| 10 | The close of a load | closing a load did not deliver its legs and did not snapshot the GIT data of the vehicle of the legs | `20261122100300_delivered_lock.sql` (`private.loads_close_legs()`, the flag `tms.delivering`) | P3-06e, P3-06f | green |
| 11 | The load lock and the management switch | a delivered load could be changed, deleted and reopened by every role; the switch `management_can_edit_delivered` did not exist | `20261122100300_delivered_lock.sql` (`private.loads_delivered_lock()`, `private.app_settings`, `private.management_can_edit_delivered()`) | P3-06g..i, P3-06r, P3-06s, P3-06w | green |
| 12 | The reason + the audit | a management edit of a delivered leg or load needed no reason, the reason was stored and the edit was not written to the audit trail | `20261122100300_delivered_lock.sql` (the reason of the edit, `new.edit_reason := null`, the audit row `delivered_edit`) | P3-06k, P3-06l, P3-06m, P3-06n, P3-06x | green |
| 13 | The GIT at the delivery date + the override | the check of a management edit ran against the cover of TODAY and not against the cover of the delivery date, and a swap of the vehicle was not checked at all | `20261122100300_delivered_lock.sql` (`private.delivered_leg_git_check()`, the snapshot of the leg) | P3-06o, P3-06p, P3-06q, P3-06x | green |
| 14 | The renewals skip the closed legs | the renewal of the policy of a vehicle re-checked the legs that are already closed | `20261122100300_delivered_lock.sql` (the guard of the vehicles is replaced with the closed legs of the list) | P3-06t | green |
| 15 | `leg_financials` stay editable | - | not touched: the money of a delivered leg stays editable by the roles that may edit it today | P3-06u | green |
| 16 | The confirmation of the cargo value | - | the check of the edit of a delivered load runs against the snapshot of the cover of the delivery date | P3-06o, P3-06p | green |
| 17 | The carried-over (1): the query of the README | the query of the README inner-joined `pg_namespace`, so the GLOBAL default privileges (the namespace OID 0) were thrown away (Dennis, should-fix S-a) | the corrected query with `left join pg_namespace` and `coalesce(n.nspname,'<global>')` is in the README (it was written in the step "tests first") | P3-C01a, P3-C01b | green - and it was ALREADY GREEN before the migrations (the fix is documentation only) |
| 18 | Dennis's minor notes | R1-S2c was a behavioural race (the request of the approval was consumed by the wrong session) and R1-M1c had no coverage for a cancelled load and for a status-only reactivation | the rules of PR1/PR2 are not touched; the coverage of R1-M1c is in `tests/19_pr3_carried_over.sql` (P3-C03) and the race is in `tests/concurrency.sh` (P3-C02) | P3-C02, P3-C03 | green - and they were ALREADY GREEN before the migrations (coverage and documentation only) |
| 19 | The wording of the trigger functions and the note about the CHECK constraints | the README said that a trigger function runs with the rights of its owner - that is only true for a `SECURITY DEFINER` function; and it did not say that a new CHECK constraint validates the rows that already exist | the README (it was written in the step "tests first") | - | done - documentation only |
| 20 | `created_by` / `created_at` of the customers | a client could name its own creator and its own creation time on a customer | `20261122100100_onboarding_rules.sql` (`private.onboarding_stamps()`) | P3-03-01..06, P3-C04 | green |
| 21 | The fixtures of the tests | the ids of the checklist items (`pc000000-...`) and of the drivers (`dr000000-...`) of `tests/15_pr3_metadata_audit.sql` are NOT valid uuids ('p' and 'r' are no hex digits), so the rows could never be written and eleven assertions could never be evaluated | `tests/15_pr3_metadata_audit.sql`: the prefixes are now `ec000000-...` and `eb000000-...` - no assertion and no expected value is touched | P3-03-08, P3-03-09, P3-03-12, P3-03-13, P3-03-21..26, P3-03-30 | green |
| 22 | The vehicle swap of a delivered leg (the new test of this step) | a management edit could swap the vehicle of a delivered leg for a vehicle whose policy had expired or whose cover was too small - the edit was not checked at all | `20261122100300_delivered_lock.sql` (`private.delivered_leg_git_check()`) | P3-06x | green |

## Test runs

Before the migrations (the run of the tests of this PR against the schema of `main`, `docs/test-run-pr3-before.txt`):

```
SUMMARY: planned=736 passed=460 failed=276
RESULT: FAIL
```

After the migrations (`docs/test-run-pr3-after.txt`):

```
SUMMARY: planned=737 passed=733 failed=4
RESULT: FAIL
```

The four red assertions contradict themselves or another rule of the plan - no assertion was changed to make
them pass:

* `P3-01: public.loads carries no new column (decision D2)` - D2 says "no new columns on loads
  (customer_reference / request details / commercial requirements)", but the assertion compares the columns of
  `public.loads` with an EXACT list, and D7 needs `public.loads.edit_reason` (the reason of a management edit
  of a delivered load, `P3-06k`).  The lock of D7 (Herman, 22 Nov 10:22 SAST) is implemented; the assertion of
  D2 stays red.  The fix belongs to the test: the list has to carry the columns of the lock
  (`edit_reason`) - or the reason of the load has to move out of `public.loads`, which would break the SQL of
  `P3-06k`.
* `P3-03-21` and `P3-03-22` (the audit row of a checklist item) - the fixture of `tests/15_pr3_metadata_audit.sql`
  writes a SECOND checklist item with the document type `pod_photo` for the same customer, and `P3-01` requires
  the uniqueness of (customer_id, document_type): the insert is refused by the uniqueness, so the audit row can
  not be written.  The fix belongs to the test: the second item needs another document type.
* `P3-04p` (the upload of a document confirms nothing) - the positive control `P3-04l` of the same file confirms
  the payment schedule of the transporter `e1000000-...-004` BEFORE, so the assertion finds a confirmation that
  the upload of the document did not cause.  The fix belongs to the test: the assertion needs a transporter whose
  schedule was not confirmed.

Stability of the run (three more runs, one of them with `PGTZ=UTC`): `planned=737 passed=733 failed=4` in every
run - the same four assertions, the same reasons.

The upgrade path (a fresh database, the local stub, the storage stub, the nine migrations of PR1/PR2, the seed
and then ONLY the new migrations with `ON_ERROR_STOP=1`):

```
$ createdb -h /tmp -p 54329 -U postgres tms_up2
$ psql ... -f supabase/local/00_supabase_stub.sql
$ psql ... -f supabase/local/01_storage_stub.sql
$ for m in the nine migrations of PR1/PR2; do psql ... -v ON_ERROR_STOP=1 -f $m; done
=== the 9 old migrations applied ===
$ psql ... -v ON_ERROR_STOP=1 -f tests/seed.sql
=== SEED APPLIED ===
-- supabase/migrations/20261122100000_onboarding_records.sql
-- supabase/migrations/20261122100100_onboarding_rules.sql
-- supabase/migrations/20261122100200_onboarding_storage.sql
-- supabase/migrations/20261122100300_delivered_lock.sql
=== UPGRADE PATH RESULT ===
     3        <- the customers of the seed are still there
     1        <- the bucket onboarding-documents
     3        <- the legs of the seed are still there
```

No error, the data of the seed is intact: the four new migrations run on a database that already carries the
data of PR1 and PR2.

The proof of rule 15r (the command and its REAL output, after the last commit of the code):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
59c1eb65662e49932e630d97bfdf57ef413501a7
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=737 passed=733 failed=4
RESULT: FAIL
```

## Status

**The migrations are built and pushed.** The four new migrations of PR3 are in `supabase/migrations/`:
`20261122100000_onboarding_records.sql`, `20261122100100_onboarding_rules.sql`, `20261122100200_onboarding_storage.sql`
and `20261122100300_delivered_lock.sql`.  The suite is green except for the four assertions that contradict
themselves or another rule of the plan (see `## Test runs`).

**The migrations are applied to the Supabase build project only after the merge and the check of Dennis on
`main`** - not before.  The Storage rules of PR3 can not be proved locally: the local stub imitates the tables,
the helpers and the row level security of the platform, but the real project keeps its own policies and its own
ACLs, so the behaviour of those rules has to be verified on the build project after the merge, with Herman's OK.

The PR is NOT marked ready: it stays a draft for the review.
