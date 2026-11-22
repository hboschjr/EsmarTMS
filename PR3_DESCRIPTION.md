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
  * ONE status list in ONE place: `private.locked_statuses()` returns text[] = '{delivered,cancelled}' and is used
    for BOTH legs and loads.  The `cancelled` status was added by Herman's decision of 22 Nov 12:56 SAST (a
    cancelled load is finished history, exactly like a delivered one) - it is ONE line of change and every lock,
    close and edit path reads the list.
  * Closing a load: moving a load to `cancelled` closes ALL of its OPEN legs in the same statement - they become
    `cancelled` and they carry the server-owned snapshot of their vehicle (an EMPTY snapshot when the leg has no
    vehicle).  A leg that was already delivered stays delivered.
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

**One list, one place.** The locked statuses live in `private.locked_statuses()`, which returns
`'{delivered,cancelled}'` and is used for BOTH the legs and the loads.  Herman's decision of 22 Nov 12:56 SAST
added the `cancelled` status: a cancelled load is finished history, exactly like a delivered one, so it is locked
in the same way.

**Closing a load closes its legs.** Moving a load to `delivered` sets ALL of its legs to `delivered` in the same
statement - EVERY open leg, also the leg that has no vehicle - and it snapshots onto every leg the GIT policy, the
cover and the expiry of the vehicle of that leg (an EMPTY snapshot when the leg has no vehicle).  Moving a load to
`cancelled` closes its open legs as `cancelled`, in the same statement and with the same snapshot; a leg that was
already delivered stays delivered (the delivery is history and a cancellation does not rewrite it). From that moment
the load row and all of its legs are locked, and NO new leg can be added to that load - by ANY role, Management
included. (Tommy's reading of "no new legs" - flagged for Herman.)  The close uses NO session flag: the lock of
the leg allows the step that closes the load (a leg that is open may become delivered) and refuses everything
else, so a client can not switch the lock off.

**The one exception, and the one switch.** Management may edit the fields of a delivered leg or a delivered load
- but only while the switch is on. The switch is a row in `private.app_settings`
(`key = 'management_can_edit_delivered'`, `value = true` by default); the table has RLS on, no policies and no
grants, so no role of the application can read it or change it - only postgres can, and turning the switch off is
an UPDATE of that row, not a schema change. A missing row means false: the switch fails closed.

**The written reason.** A Management edit of a delivered row has to set the new write-only column `edit_reason`
in the same statement, and the reason has to be real: the rule of the override of the GIT check - at least TEN
visible characters (the whitespace and the invisible characters do not count) and at least one letter or digit.
`null`, `''`, a blank, an invisible-only reason and a one letter reason are all refused. The guard writes an
audit row with the action `delivered_edit` - the actor, the actor role, the table, the record id, the old and
the new values and the reason - and then stores `edit_reason` as NULL. The column is stored NULL on EVERY write
of the loads and the legs - whether or not a reason was consumed - so a reason left behind by an earlier write
can never be the reason of a later edit.

**The GIT check still runs, against the day of the delivery.** A Management edit that changes the cargo value
(`loads.load_value_zar`), the vehicle or the delivery date of a delivered leg runs the full GIT check - but
against the cover that applied ON THE DELIVERY DATE, not against the cover of today. That is what the snapshot on
the leg is for: a downward correction after the policy has expired is stored, a raise above the cover of the
delivery date is refused. A raise is only possible with the existing normal Management override
(`public.git_overrides`, which is already audited) - and the override counts ONLY for the leg it names: a cargo
value edit checks every leg of the load on its own, and the override of one leg does not carry the other legs of
the load nor a leg of another load of the same transporter (`P3-06y`). If the vehicle is changed, the database has
no policy history, so the CURRENT policy of the new vehicle is judged against the delivery date - flagged for
Dennis.

**The snapshot belongs to the server.** The three `git_snapshot_*` columns of a leg are written by the database
only: no client, no role and no reason may write them - a change is refused. The server takes the snapshot when
the leg is closed and it RE-TAKES it when Management swaps the truck of a delivered leg, from the policy of the
NEW truck (judged at the delivery date). A leg WITHOUT a snapshot carries NO cover: the GIT check fails closed and
the edit is refused unless that leg has its own override. The expiry of the snapshot is judged against the
DELIVERY DATE - the policy of today is never the test of a delivery that already happened.

**The cargo value is not exempted.** The GIT check uses `loads.load_value_zar` - the cargo value of the load, the
only money column of the loads and the legs. The customer rate and the transporter cost live in `leg_financials`
and are not used for GIT. The cargo value is locked WITH the load: it is editable only by Management, under the
rules above.

**The renewals still work.** A vehicle whose legs are closed may have its policy renewed - a lower cover, a new
policy number, a later expiry. A closed leg is not re-checked and the renewal never rewrites the stored snapshot of a
delivered leg.  **A renewal does not block a later write that does not change the value of the load** (a notes edit, a
plain cancel, a delivery - the rule of the review round 7).  **A renewal does stop the grants of that truck from
matching**, so a CHANGE OF THE VALUE after a renewal needs a FRESH grant (the rule fails closed) - the open question for
Max is in the section of the round 7 below. The `leg_financials` of a delivered leg stay
editable by exactly the roles that may edit them today (Finance, Management and the Operations user that entered
them).

**Hermes reaches no delivered load and no delivered leg**, with the switch on and with the switch off. The row
level security gives Hermes no UPDATE reach on the loads and on the legs, so an UPDATE of Hermes changes no row
and raises no error - the refusal IS the row that does not change (`P3-06s`). The reach of Hermes is not widened,
not even for a refusal that a trigger could carry.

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
| 7 | Payment schedules + approvals | a payment schedule that holds nothing but whitespace could be confirmed - there was nothing to approve | `20261122100100_onboarding_rules.sql` (`private.transporters_payment_schedule_guard()`), `20261122100600_blank_schedule_null.sql` (**the decision of 22 Nov 13:03 SAST reverses the rule of the plan**: a blank schedule is not an error - the server stores it as MISSING (NULL) and it confirms like any other) | P3-04n, R1-2, R1-S3b/c, R3-7/9, P3R1-9 | green |
| 8 | Storage | there was no bucket, no policy on `storage.objects` and the platform handed the storage tables to `anon` and to `authenticated` with EVERY privilege | `20261122100200_onboarding_storage.sql` (the bucket, the policies, the removal of the privileges, and the immutability for the APPLICATION through the GRANTS and the POLICIES - NO UPDATE grant, NO DELETE grant, NO UPDATE policy, NO DELETE policy and **NO trigger on `storage.objects`**, see the owner review) | P3-05a..at | green |
| 9 | The leg lock (D7) | a leg whose status is `delivered` could be updated, deleted and reopened by every role, the owner of the table included | `20261122100300_delivered_lock.sql` (`private.legs_delivered_lock()`, `private.legs_no_new_leg()`) | P3-06a..d, P3-06j | green |
| 10 | The close of a load | closing a load did not deliver its legs and did not snapshot the GIT data of the vehicle of the legs | `20261122100300_delivered_lock.sql` (`private.loads_close_legs()`, the flag `tms.delivering`) | P3-06e, P3-06f | green |
| 11 | The load lock and the management switch | a delivered load could be changed, deleted and reopened by every role; the switch `management_can_edit_delivered` did not exist | `20261122100300_delivered_lock.sql` (`private.loads_delivered_lock()`, `private.app_settings`, `private.management_can_edit_delivered()`; **hermes reaches NO delivered load**: there is NO policy for hermes - the reach of hermes is not widened, not even for a refusal that a trigger could carry - an UPDATE of hermes changes no row and raises no error) | P3-06g..i, P3-06r, P3-06s, P3-06w | green |
| 12 | The reason + the audit | a management edit of a delivered leg or load needed no reason, the reason was stored and the edit was not written to the audit trail | `20261122100300_delivered_lock.sql` (the reason of the edit, `new.edit_reason := null`, the audit row `delivered_edit`) | P3-06k, P3-06l, P3-06m, P3-06n, P3-06x | green |
| 13 | The GIT at the delivery date + the override | the check of a management edit ran against the cover of TODAY and not against the cover of the delivery date, a swap of the vehicle was not checked at all, and an override of a leg of the SAME TRANSPORTER was allowed to carry a load that it does not name | `20261122100300_delivered_lock.sql` (`private.delivered_leg_git_check()`, the snapshot of the leg, and the check of a cargo value edit LEG BY LEG: an override counts ONLY for the leg it names - `private.git_check_leg`) | P3-06o, P3-06p, P3-06q, P3-06x, P3-06y | green |
| 14 | The renewals skip the closed legs | the renewal of the policy of a vehicle re-checked the legs that are already closed | `20261122100300_delivered_lock.sql` (the guard of the vehicles is replaced with the closed legs of the list) | P3-06t | green |
| 15 | `leg_financials` stay editable | - | not touched: the money of a delivered leg stays editable by the roles that may edit it today | P3-06u | green |
| 16 | The confirmation of the cargo value | - | the check of the edit of a delivered load runs against the snapshot of the cover of the delivery date, leg by leg: each leg of the load is checked on its own and the override of that leg bypasses that leg only | P3-06o, P3-06p, P3-06y | green |
| 17 | The carried-over (1): the query of the README | the query of the README inner-joined `pg_namespace`, so the GLOBAL default privileges (the namespace OID 0) were thrown away (Dennis, should-fix S-a) | the corrected query with `left join pg_namespace` and `coalesce(n.nspname,'<global>')` is in the README (it was written in the step "tests first") | P3-C01a, P3-C01b | green - and it was ALREADY GREEN before the migrations (the fix is documentation only) |
| 18 | Dennis's minor notes | R1-S2c was a behavioural race (the request of the approval was consumed by the wrong session) and R1-M1c had no coverage for a cancelled load and for a status-only reactivation | the rules of PR1/PR2 are not touched; the coverage of R1-M1c is in `tests/19_pr3_carried_over.sql` (P3-C03) and the race is in `tests/concurrency.sh` (P3-C02) | P3-C02, P3-C03 | green - and they were ALREADY GREEN before the migrations (coverage and documentation only) |
| 19 | The wording of the trigger functions and the note about the CHECK constraints | the README said that a trigger function runs with the rights of its owner - that is only true for a `SECURITY DEFINER` function; and it did not say that a new CHECK constraint validates the rows that already exist | the README (it was written in the step "tests first") | - | done - documentation only |
| 20 | `created_by` / `created_at` of the customers | a client could name its own creator and its own creation time on a customer | `20261122100100_onboarding_rules.sql` (`private.onboarding_stamps()`) | P3-03-01..06, P3-C04 | green |
| 21 | The fixtures of the tests | the ids of the checklist items (`pc000000-...`) and of the drivers (`dr000000-...`) of `tests/15_pr3_metadata_audit.sql` are NOT valid uuids ('p' and 'r' are no hex digits), so the rows could never be written and eleven assertions could never be evaluated | `tests/15_pr3_metadata_audit.sql`: the prefixes are now `ec000000-...` and `eb000000-...` - no assertion and no expected value is touched | P3-03-08, P3-03-09, P3-03-12, P3-03-13, P3-03-21..26, P3-03-30 | green |
| 22 | The vehicle swap of a delivered leg (the new test of this step) | a management edit could swap the vehicle of a delivered leg for a vehicle whose policy had expired or whose cover was too small - the edit was not checked at all | `20261122100300_delivered_lock.sql` (`private.delivered_leg_git_check()`) | P3-06x | green |

## Owner review (Tommy)

Tommy checked the four red assertions and the deviations of the implementation (rule 15s, 22 Nov 2026) and ruled
on them.  The result is the commit `aefb487` ("PR3: owner review fixes (override per leg, no Hermes policy, no
trigger on storage.objects, three test fixtures)").

1. **`P3-01` "loads carries no new column (D2)" - the TEST was wrong.**  D2 bars only the CUSTOMER-REFERENCE
   fields of the loads (no customer_reference, no request details, no commercial requirements) and D7 needs
   `public.loads.edit_reason` (the reason of a management edit of a delivered load, `P3-06k`).  The list of the
   columns of the loads allows EXACTLY that one column and nothing else.
2. **`P3-03-21` / `P3-03-22` - a FIXTURE.**  The checklist of a customer holds one item per document type, and
   the items 101 and 102 of `tests/15_pr3_metadata_audit.sql` had already taken `proof_of_delivery` and
   `pod_photo`: the two new items now use the document types `waybill` and `delivery_note`.
3. **`P3-04p` - a FIXTURE.**  The positive control `P3-04l` had already confirmed the payment schedule of the
   transporter `e1000000-...-004`, so the upload of the document now happens on the transporter
   `e1000000-...-005`, whose schedule was never confirmed.
4. **The GIT override - the SEMANTICS were wrong.**  An override counts ONLY for the leg it names (the existing
   rule of `private.git_check_leg`: a row for that leg_id).  The "leg of the same transporter" lookup is out of
   `20261122100300_delivered_lock.sql`; a cargo value edit checks every leg of the load on its own and the
   override of a leg bypasses THAT leg only.  `P3-06p` now creates the override for the leg of the load that is
   edited, and the new `P3-06y` proves that an override of a leg of ANOTHER load of the same transporter does NOT
   let the edit through - the edit is refused and the value stays as it was.
5. **Hermes - the policy `loads_update_delivered_hermes` is OUT.**  The reach of hermes is not widened, not even
   for a refusal that a trigger could carry.  The RLS gives hermes no UPDATE reach on the loads and on the legs,
   so an UPDATE of hermes changes no row and raises no error: THE REFUSAL IS THE ROW THAT DOES NOT CHANGE.
   `P3-06s` counts the rows that hermes changes - 0 on the delivered loads and on the delivered legs, with the
   switch on and with the switch off - and its comment says why hermes sees no error.
6. **Storage - the trigger is OUT.**  On a real Supabase project `storage.objects` belongs to the platform and
   the Storage server itself updates and deletes the objects through its own roles (the controlled cleanup of the
   orphans - the risk that Kimi noted in the plan of PR3), so a trigger that blocks every role could break the
   uploads and the controlled cleanup.  The immutability for the APPLICATION comes from the GRANTS and the
   POLICIES: `authenticated` has no UPDATE grant and no DELETE grant on `storage.objects`, and there is no UPDATE
   policy and no DELETE policy.  `P3-05am` and `P3-05an` now prove that every role of the application (finance,
   administration, operations, management, hermes) and `anon` can neither UPDATE nor DELETE an onboarding object
   - the stored object stays unchanged - and their comment says that the roles of the platform themselves may
   (the controlled cleanup of the orphans).

## Test runs

Before the migrations (the run of the tests of this PR against the schema of `main`, `docs/test-run-pr3-before.txt`):

```
SUMMARY: planned=736 passed=460 failed=276
RESULT: FAIL
```

After the migrations and after the fixes of the owner review (`docs/test-run-pr3-after.txt`):

```
SUMMARY: planned=738 passed=738 failed=0
RESULT: PASS
```

The four red assertions of the first run were three FIXTURES and one WRONG ASSERTION; the owner ruled on them (see
`## Owner review (Tommy)`) and the suite is green.  No rule of the plan and no assertion of the plan was changed to
make them pass - the three fixtures were fixtures, the one assertion was wrong, and the other three points of the
owner review changed the CODE (the override per leg, the policy of hermes and the trigger of the storage).

Stability of the run (three more runs, one of them with `PGTZ=UTC`): `planned=738 passed=738 failed=0` in every
run - the same 738 assertions, the same result.

Stability of the run after the decision of the owner on the closure race `P3R1-C1` (the round 1 section): EIGHT
consecutive runs of the suite of 800 assertions, every one of them `planned=800 passed=800 failed=0` /
`RESULT: PASS` - the same 800 assertions, the same result, eight times in a row.  The last of the eight runs is
`docs/test-run-pr3-r1-after.txt`.

Stability of the run after the decisions of Herman of 22 Nov 12:56 SAST (the cancelled lock and the missing
payment schedule): the run before the migration of the cancelled lock is RED on purpose -
`planned=823 passed=805 failed=18` (`docs/test-run-pr3-r1-cancelled-before.txt`) - and after the migration the
suite is GREEN: `planned=826 passed=826 failed=0`, in five consecutive runs (four of them with the default time
zone and one with `PGTZ=UTC`).  That run is in the HISTORY of the repository - the file
`docs/test-run-pr3-r1-after.txt` holds the run of the latest round.

Stability of the run after the decision of Dennis and Herman of 22 Nov 13:03 SAST (a BLANK payment schedule is a
MISSING one): the run before the migration is RED on purpose - `planned=862 passed=825 failed=37`
(`docs/test-run-pr3-r1-blank-before.txt`, the 37 red assertions are the blank payment schedule) - and after the
migration the suite is GREEN: `planned=862 passed=862 failed=0` (`docs/test-run-pr3-r1-after.txt`), in five
consecutive runs (four of them with the default time zone and one with `PGTZ=UTC`).

The upgrade path (a fresh database, the local stub, the storage stub, the nine migrations of PR1/PR2, the seed
and then ONLY the new migrations with `ON_ERROR_STOP=1`):

```
$ createdb -h /tmp -p 54329 -U postgres tms_up3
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
 customers | bucket | legs
-----------+--------+------
         3 |      1 |    3
(1 row)
```

No error, the data of the seed is intact: the four new migrations run on a database that already carries the
data of PR1 and PR2.

The proof of rule 15r (the command and its REAL output, after the last commit of the code - the commit
`aefb4878b6a53332bf53dbe404a903b9e5984897`):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
aefb4878b6a53332bf53dbe404a903b9e5984897
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=738 passed=738 failed=0
RESULT: PASS
```

## Status

**The migrations are built and pushed.** The ten new migrations of PR3 are in `supabase/migrations/`:
`20261122100000_onboarding_records.sql`, `20261122100100_onboarding_rules.sql`, `20261122100200_onboarding_storage.sql`,
`20261122100300_delivered_lock.sql`, `20261122100400_pr3_review_r1.sql` (the review round 1 of Dennis),
`20261122100500_cancelled_lock.sql` (the decisions of Herman of 22 Nov 12:56 SAST),
`20261122100600_blank_schedule_null.sql` (the decision of Dennis and Herman of 22 Nov 13:03 SAST: a blank
payment schedule is a MISSING one),
`20261122100700_pr3_review_r2.sql` (the six must-fixes N1 to N6 of the review round 2 of Dennis),
`20261122100800_pr3_r2_override_binding.sql` (the owner review of N2, cycle 2: a GIT override covers only its own
truck, its own value and its own day) and
`20261122100900_pr3_r2_override_named_grant.sql` (the owner review of N2, cycle 3: a GIT override NAMES the truck,
the value and the day that it approves).
The suite is GREEN: `planned=954 passed=954 failed=0` (see `## Test runs` and the review round 2 section) - and
it is GREEN in the consecutive runs of the round 1, of the decisions of Herman, of the round 2 and of the owner
review of N2 (and in a run with the timezone of the runner forced to UTC).  The closure race `P3R1-C1` is CLOSED for this round by a DECISION of the
owner: the deadlock it finds is the same clean class as the race d of PR1/PR2 and the R4 deadlock ("deadlock, one
aborted, consistent"), the assertion accepts ALL of its consistent outcomes (the two of the deadlock and the third
one: the edit of operations was committed BEFORE the close of the load started - a legitimate serial order and not
a bug) and the loser of the deadlock changed nothing - it is retryable.  The lock order of PR1 is NOT changed in
this round; that is flagged for the round 2.

**The migrations are applied to the Supabase build project only after the merge and the check of Dennis on
`main`** - not before.  The Storage rules of PR3 can not be proved locally: the local stub imitates the tables,
the helpers and the row level security of the platform, but the real project keeps its own policies and its own
ACLs, so the behaviour of those rules has to be verified on the build project after the merge, with Herman's OK.

The PR is marked ready for the review: the owner review of Tommy (rule 15s) has been applied and the suite is
green.  It is NOT merged - the merge is the decision of Dennis and Herman.

## Review round 1 (Dennis, head 77647925)

**The verdict of Dennis was FAIL with nine must-fixes.** All nine are fixed in ONE new migration -
`supabase/migrations/20261122100400_pr3_review_r1.sql` - and the tests of the round are in
`tests/20_pr3_review_r1.sql` (51 assertions), `tests/concurrency.sh` (three closure races) and
`tests/upgrade.sh` (the upgrade test, 8 assertions).  The nine old migrations of PR1 and PR2 are NOT touched.

**The commits of this round**

| commit | what |
|---|---|
| `c4d87cd` | the failing tests of the round: the nine must-fixes, the should-fixes S1, S2, S3 and S5, the three closure races and the upgrade test (the run against the old schema is RED: `planned=800 passed=755 failed=45`) |
| `c36e755` | the fixes: the new migration, the README and the run against the fixes (`planned=800 passed=800 failed=0`) |
| `c505955` | the decision of the owner on the closure race `P3R1-C1`: the assertion accepts both consistent outcomes of the close/leg-edit deadlock (the lock order of PR1 is not changed) - eight consecutive runs, each `planned=800 passed=800 failed=0` |
| `4e41d39` | the failing tests of the decision of Dennis and Herman of 22 Nov 13:03 SAST: a BLANK payment schedule is a MISSING one (the run against the old code is RED: `planned=862 passed=825 failed=37`) and the THIRD consistent outcome of the closure race `P3R1-C1` (the edit of operations was committed BEFORE the close of the load started - a legitimate serial order and not a bug) |
| `e38b690` | the fix of that decision: the new migration `20261122100600_blank_schedule_null.sql`, the test of the plan that the decision changed (`P3-04n`) and the run against the fix (`planned=862 passed=862 failed=0`) |

**Before and after (15r)**

```
before the fixes (the new tests against the old schema):
SUMMARY: planned=800 passed=755 failed=45

after the fixes:
SUMMARY: planned=800 passed=800 failed=0
RESULT: PASS
```

All 738 assertions of the old suite pass in BOTH runs - the 45 red assertions of the "before" run are the new
ones of this round (and the 17 of the new ones that already held).

**The nine must-fixes**

| # | Finding | Root cause | Fix | Test(s) | Result |
|---|---|---|---|---|---|
| 1 | the leg lock trusts the client settable GUC `tms.delivering` | the flag was read by the lock of the leg, so any SQL session could switch the lock off | the flag is used NOWHERE: the close moves the legs from open to delivered (which the lock allows) and the lock refuses everything else on its own | `P3R1-1a` .. `P3R1-1d` | green |
| 2 | a stale `edit_reason` counts as the reason of a later edit | `edit_reason` is a stored column, so a value left by an earlier write was still there | the column is stored NULL on EVERY insert and EVERY update of the loads and the legs | `P3R1-2a` .. `P3R1-2e` | green |
| 3 | the close does not close a leg without a vehicle, the upgrade has no backfill and a NULL snapshot fails open | `loads_close_legs` inner joined the transporter vehicles, there was no backfill for the loads delivered before PR3 and a NULL cover was skipped | the close delivers EVERY open leg (a left join: an EMPTY snapshot when there is no vehicle), the migration backfills the legs of the loads that were delivered before PR3 and a NULL snapshot is NO COVER (the edit is refused unless that leg has its own override) | `P3R1-3a` .. `P3R1-3e`, the upgrade test (8 assertions) | green |
| 4 | the three `git_snapshot_*` columns are ordinary writable columns and are not re-taken on a swap | the columns were writable and the close wrote them from the OLD truck | the columns belong to the SERVER (a client may never write them - any change is refused) and the server re-takes the snapshot on a Management swap from the NEW truck | `P3R1-4a` .. `P3R1-4i` | green |
| 5 | a delivery date edit is not checked against the expiry of the snapshot | `p_delivery_date_changed` was never used | the expiry of the snapshot is judged against the DELIVERY DATE (a date beyond the expiry of the snapshot is refused) | `P3R1-5a`, `P3R1-5b` | green |
| 6 | the check of a delivered leg compares the expiry of the policy with `current_date` | the policy of today was the test of a delivery that already happened | the expiry is judged against the DELIVERY DATE only (a swap onto a truck whose policy covered the delivery date and has expired since is stored and audited) | `P3R1-6a`, `P3R1-6b` | green |
| 7 | finance can change the new transporter columns | `transporters_guard` listed only the columns that existed when it was written | finance may change NOTHING but the two payment schedule confirmation fields - the whitelist is the whole row, so a column of the future is refused as well | `P3R1-7a` .. `P3R1-7e` | green |
| 8 | a driver or a truck may be moved to another transporter while a compliance document references it | the move was not checked against the compliance documents | the move is REFUSED while a document references the driver or the truck (the documents are the evidence of one transporter); a move without documents is still allowed | `P3R1-8a` .. `P3R1-8f` | green |
| 9 | a BLANK payment schedule is REFUSED at the confirmation | the must-fix 9 of this round treated a blank schedule as an ERROR (`payment schedule refused: a blank payment schedule can not be confirmed`), but per Herman a MISSING schedule is allowed (a schedule is an estimate and it may change) - so a blank schedule has to MEAN a missing one, not be an error | the refusal is REMOVED (`private.transporters_payment_schedule_guard()` is replaced) and the SERVER stores a blank schedule as MISSING (NULL) - on the INSERT and on the UPDATE, for every role.  The test of "blank" is the visible characters test of the reasons: no VISIBLE character is left after the whitespace and the invisible characters are stripped.  A change of a real schedule to a blank one is a change of the schedule (the confirmation that belonged to the old schedule is cleared) and a missing schedule confirms exactly like before (`P3R1-Y1`) | `P3R1-9` (36 assertions), `P3-04n` | green |

**The should-fixes of this round**

| # | Finding | Root cause | Fix | Test(s) | Result |
|---|---|---|---|---|---|
| S1 | the `bucket_id` of a compliance document may be changed | the ownership trigger froze the object, the transporter, the vehicle and the driver - not the bucket | the bucket is frozen as well | `P3R1-S1a`, `P3R1-S1b` | green |
| S2 | a one letter reason is a reason | the reason of a management edit was checked with `[[:alnum:]]` only | the reason uses the override reason rule: at least ten visible characters and a letter or a digit | `P3R1-S2a`, `P3R1-S2b` | green |
| S3 | `app_users.created_at` is backdatable by management | the table had no row trigger for the creation time | the creation time belongs to the server: it is stamped on the insert and frozen after it | `P3R1-S3a` .. `P3R1-S3c` | green |
| S4 | the bucket insert left a pre-existing public bucket public | `on conflict (id) do nothing` kept the old row | the insert sets `public = false` on a bucket that is already there | the upgrade test (assertion 7) | green |
| S5 | `customers.name` has no nonblank check | the table had no check on the name | the name has to hold a letter or a digit | `P3R1-S5a`, `P3R1-S5b` | green |
| S6 | the plan says "upload first", but the policy needs the document row first | the text of the plan was wrong | the app inserts the `compliance_documents` row FIRST and uploads afterwards.  The snapshot is taken at the CLOSE of the load from the policy of that moment - fine as long as the loads close promptly; the policy history (`git_policy_start`) comes later | the text of this description | done |

**The closure races (Dennis 15p) - `tests/concurrency.sh`**

| race | what it races | result |
|---|---|---|
| `P3R1-C1` | the close of a load against an operations edit of its leg | green - the assertion accepts ALL THREE consistent outcomes of the race (see below) |
| `P3R1-C2` | the close of a load against a raise of the cargo value | green (the raise is refused, the load ends delivered with the old value) |
| `P3R1-C3` | the close of a load against a cut of the cover of the truck | green (the cut changes no row, the load ends delivered with the old cover) |

**`P3R1-C1` was a NEW finding of this round and it is now CLOSED - by a DECISION of the owner, not by a change of
the schema.** The close of a load and an operations edit of one of its legs can DEADLOCK: the lock order is
inverted.  The close takes the LOAD row (FOR UPDATE) and then the leg row (the AFTER trigger of the load delivers
the legs); the edit takes the LEG row (the row lock of the UPDATE is taken before the BEFORE trigger runs) and then
the LOAD row (`private.git_lock_leg` inside `private.legs_guard`).  The two paths lock in the opposite order, so
PostgreSQL aborts ONE of the two sessions with `deadlock detected`.  The lock order of PR1 is NOT changed in this
round - that change touches the lock of the legs of PR1 and the races of PR2 and it needs its own review; it is
flagged for the round 2.

**The decision of the owner (rule 15s): the assertion accepts BOTH consistent outcomes of the race and fails on
every outcome that is NOT consistent.**  The assertion is on the state that is STORED and on the OUTPUT of the two
sessions:

| outcome | the stored state | the output of the sessions |
|---|---|---|
| 1 - the close won the race | the load is `delivered`, the leg is `delivered` and it keeps its ORIGINAL delivery date | A committed; B was either REFUSED by the delivered lock (`the leg ... is delivered and may not be changed by operations`) or ABORTED by the deadlock (`deadlock detected`) |
| 2 - the edit won the race | the load is still `active`, the leg is still `planned` and it carries the NEW delivery date of B | A was ABORTED with `deadlock detected`; B committed |
| 3 - the edit was committed FIRST and the close ran after it | the load is `delivered`, the leg is `delivered` and it carries the NEW delivery date of B | A committed; B committed; neither session failed |

**The third outcome (owner, rule 15s, 22 Nov 2026).**  Both sessions of the race start in the BACKGROUND, so
sometimes the edit of B runs and COMMITS before the close of A even starts.  That is a legitimate SERIAL order (B
first, A second) and not a bug: the close of A then closes the leg that already carries the new delivery date of
B.  The order is PROVED by the output of the two sessions, not guessed:
  * `A_PRE` - the close reads the leg WITHOUT a lock before it starts; the value is `new` only when the commit of
    B has already happened (a reader sees only the committed rows);
  * `B_TS` and `A_TS` - the clock at the end of the edit of B (its commit follows immediately) and the clock at
    the start of the close of A; a `B_TS` that is earlier than the `A_TS` proves the same order.
A delivered load with a changed date and NO proof of that order is still NOT ok.

**ALL THREE outcomes leave a CONSISTENT database**: the transaction that lost the deadlock changed NOTHING (it was
rolled back in full) and it is **RETRYABLE** - the loser may simply run its statement again.  This is the same
class as the race d of PR1/PR2 and the R4 deadlock that the owner accepted as clean ("deadlock, one aborted,
consistent").  Every other outcome is NOT ok and prints the state and the error lines of both sessions: a
delivered load with an open leg, a delivered leg with a changed date that was not committed first, both sessions
committed without that order, or an error that is neither the refusal of the lock nor the deadlock.  The ok line
names the outcome that happened.

**The stability of the suite (eight consecutive runs, `docs/test-run-pr3-r1-after.txt` is the last one):** every
one of the eight runs was `planned=800 passed=800 failed=0` / `RESULT: PASS`, and the race ended in a consistent
outcome every time - six times in outcome 2 (the close was the victim of the deadlock) and twice in outcome 1 (the
close won and the edit of operations was refused by the delivered lock).  The commit of the fix is
`c5059552a89ea725dcfebaf21305407f42dfed11`.

**The upgrade test (Dennis 15p) - `tests/upgrade.sh`.** A separate scratch database (`tms_upgrade_r1`, dropped
at the end, the database of the runner is never touched): the nine migrations of PR1 and PR2, the seed, a load
that was delivered before PR3 with two legs (one of them without a vehicle) and a PUBLIC bucket of the same name
- and only then the migrations of PR3.  The eight assertions: the migrations apply, the backfill delivers the
legs of the load that was delivered before PR3, the backfill takes the snapshot of the vehicle, the leg without a
vehicle keeps an EMPTY snapshot, the backfilled leg is LOCKED for operations, the load is still delivered, the
pre-existing public bucket is private and the upgrade leaves the load and its legs consistent.

**Skipped in this round (with the reason)**

* ~~the scope of an override after a swap~~ - DONE in the review round 2: the override is bound to the truck, the
  day and the amount it was granted for (the must-fix N2 below).  Herman's question is answered by the owner
  design of the round 2.
* Hermes reads the new customer columns (VAT, address, registration) - Herman has to confirm;
* `git_policy_start` and the policy history - a later PR (a policy that started after the delivery date is
  accepted today, because there is no start date);
* the real Supabase Storage checks (the owner of `storage.objects` and `storage.buckets`, the effect of the
  REVOKEs on the real project, the policies of the platform, an upload, a read, an update and a delete per role)
  - after the merge, read only, with Herman's OK.

**The text of D7 that this round changed** - the delivered lock section above: no session flag (the close moves
the legs from open to delivered and the lock allows that on its own), the reason is needed for EVERY edit and is
stored NULL on every write (a reason of an earlier write can never be the reason of a later edit), the snapshot
is owned by the server and is re-taken on a truck swap, a leg without a snapshot is NO COVER (the check fails
closed) and the expiry is judged against the DELIVERY DATE and never against today, and a driver or a truck
that a compliance document references may not be moved to another transporter.

### Herman's decisions (22 Nov 12:56 SAST)

Herman answered the two questions that the review round 1 of Dennis left open.  Both decisions are built, in ONE
new migration - `supabase/migrations/20261122100500_cancelled_lock.sql` - and the tests of the decisions are in
`tests/21_pr3_cancelled_lock.sql` (22 assertions).  The nine old migrations of PR1 and PR2 and the five migrations
of PR3 are NOT touched.

**Decision 1 - YES: a cancelled load is LOCKED, exactly like a delivered load.**

A cancelled load is finished history, exactly like a delivered one.  The ONE list of the locked statuses grows:
`private.locked_statuses()` returns `'{delivered,cancelled}'` - and nothing else hard-codes `delivered` for the
lock: the lock of the leg, the lock of the load, the rule of the new leg, the close of a load, the guard of the
vehicle and the backfill all read the list.

| rule | test | result |
|---|---|---|
| a cancelled load is not changed by finance, administration or operations | `P3R1-X1` | green |
| the legs of a cancelled load are not changed by those roles either | `P3R1-X2` | green |
| hermes reaches no cancelled load and no cancelled leg - with the switch on and with the switch off | `P3R1-X3`, `P3R1-X4` | green |
| management may edit a cancelled load with a written reason: the edit is stored, the reason is stored NULL and the audit row carries the actor, the role, the old and the new value and the reason (the action stays `delivered_edit`) | `P3R1-X5a` .. `P3R1-X5c` | green |
| management may not edit a cancelled load without a reason | `P3R1-X6` | green |
| a cancelled load is never reopened (cancelled -> active, cancelled -> draft, cancelled -> delivered) and a delivered load is never moved to cancelled | `P3R1-X7` .. `P3R1-X9` | green |
| NO new leg goes into a cancelled load - by ANY role | `P3R1-X10` | green |
| cancelling a load closes ALL of its open legs in the same statement (they become `cancelled`) and a leg that was already delivered stays delivered | `P3R1-X11` | green |
| the closed leg carries the server-owned snapshot of its vehicle and the leg without a vehicle is closed too (an EMPTY snapshot) | `P3R1-X12a`, `P3R1-X12b` | green |
| the catalog: `private.locked_statuses()` = `'{delivered,cancelled}'` | `P3R1-X13` | green |
| the GIT check of a management edit runs against the cover of the delivery date: a raise above the cover is refused and a leg WITHOUT a snapshot carries NO cover (the check fails closed, unless that leg has its own override) | `P3R1-X14` .. `P3R1-X15b` | green |
| a cancelled leg may not be deleted by anybody (the owner of the table included) | `P3R1-X16` | green |
| the UPGRADE: the backfill closes the open legs of the loads that were cancelled before this migration (they become `cancelled` with their snapshot) and those legs are locked | the upgrade test (the assertions 9, 10 and 11) | green |

The management exception is the one of the delivered load: the switch `management_can_edit_delivered` (a missing
row means "no"), a written reason per edit (the override reason rule), the reason stored NULL on every write,
the GIT check against the cover of the delivery date and the audit row with the action `delivered_edit` - the
action name is NOT renamed, so the audit of a locked row reads the same in both cases.

**Decision 2 - NO: a missing (NULL) payment schedule is NOT refused at the confirmation.**

A schedule is an estimate and it may change, so a transporter whose `payment_schedule` is NULL may be confirmed:
the confirmation is stored and the request is consumed.  The refusal of a BLANK schedule (the must-fix 9 of the
review round 1) is REMOVED by the decision of 22 Nov 13:03 SAST (see the next section): a blank schedule is
stored as MISSING and it confirms like any other.

| rule | test | result |
|---|---|---|
| a transporter whose payment schedule is MISSING may be confirmed (the confirmation is stored) | `P3R1-Y1a` | green - it held before the migration too, it is the coverage of the decision |
| the confirmation of the missing schedule consumed the request | `P3R1-Y1b` | green - it held before the migration too |

**The tests that the decision changed**

| test | what it asserted before | what it asserts now |
|---|---|---|
| `P2-03c` | the raise of the value of a cancelled load above the cover is STORED (the rule of M1 of the review round 1 of PR2) | the raise is REFUSED for operations (the cancelled lock) and the value stays as it was |
| `P2-03c2` (new) | - | management is refused as well: the GIT check of the delivery date refuses the raise above the cover |
| `P2-03d` | the renewal of the cover of the vehicle of a cancelled load is stored | UNCHANGED and still green: a closed leg is not re-checked |
| `P3-C03a` | the re-activation of a cancelled load is refused by the GIT check | the re-activation is refused by the LOCK, and the value of the load stays at 1000.00 (the raise of the setup is refused by the lock as well) |
| `P3-C03b` | the status-only re-activation is refused by the GIT check | the status-only re-activation is refused by the LOCK |
| `P3-C03c` | the POSITIVE CONTROL: a cancelled load whose vehicle is covered may be made active again | there is no positive control any more: a cancelled load is never reopened, by anybody |
| `P3-06v` | `private.locked_statuses()` is `{delivered}` | `private.locked_statuses()` is `{delivered,cancelled}` |

`R1-M1a` (the renewal of the policy of a vehicle with a delivered and a cancelled load), `P2-11c` (a leg may be
inserted with the status `cancelled`) and the loadcon test of PR1 need NO change: a closed leg is not re-checked
and the loadcon of a cancelled load is never changed.

**The note for the PR of the loads (plan v3)** - the conversion of an LC into an ML CANCELS the LC and carries
its legs over to the ML.  With the cancelled lock that conversion may NOT be a plain UPDATE of the legs of the
cancelled LC: the lock refuses it (the legs of a cancelled load are closed).  The conversion has to move or copy
the legs in a CONTROLLED server function that the lock knows about - the same way the close of a load closes its
legs.  This PR does NOT build that function.

### The decision of Dennis and Herman (22 Nov 13:03 SAST): a BLANK payment schedule is a MISSING one

Herman answered the third question of the review round 1: the must-fix 9 refused a BLANK payment schedule at the
confirmation.  Herman said NO to the refusal: a schedule is an ESTIMATE and it may change, so a MISSING schedule
is allowed - and a blank schedule has to MEAN a missing one.  The change is built in ONE new migration -
`supabase/migrations/20261122100600_blank_schedule_null.sql` - and the tests of the decision are in
`tests/20_pr3_review_r1.sql` (the block of `P3R1-9`, 36 assertions) and in `tests/16_pr3_approvals.sql` (the
`P3-04n`, which the decision changed).  The nine old migrations of PR1 and PR2 and the six migrations of PR3
are NOT touched.

**The rule**

* a `payment_schedule` that is BLANK is stored as MISSING (NULL) - on the INSERT and on the UPDATE, for EVERY
  role (the server does it, the client may not write a blank one);
* the test of "blank" is the visible characters test of the reasons (`private.visible_text()`): no VISIBLE
  character is left after the whitespace (the ordinary spaces, the tabs, the newlines, the carriage returns,
  U+0085) and the invisible characters (the no-break space U+00A0, the zero width space U+200B, U+FEFF, U+2060,
  U+180E, U+200C, U+200D, U+00AD) are stripped.  A schedule that holds a visible character that is not a letter
  or a digit ('-') is NOT blank and it stays as it is;
* the confirmation of a MISSING schedule is NOT refused - it is stored and it consumes the request (exactly like
  before, `P3R1-Y1`);
* a change of a REAL schedule to a blank one IS a change of the schedule: the schedule that is stored is MISSING
  and the confirmation that belonged to the old schedule is cleared.

**The root cause** - the must-fix 9 of the review round 1 replaced the rule of PR3 ("a blank payment schedule can
not be confirmed") with the visible characters test, so a schedule of nothing but whitespace was an ERROR at the
confirmation.  Per Herman a missing schedule is ALLOWED, so the error was the wrong rule: a blank schedule is not
an error, it is a missing one.  The refusal is removed (`private.transporters_payment_schedule_guard()` is
replaced) and the normalisation is done by the SERVER - a BEFORE trigger of its own
(`transporters_trg_blank_schedule`) that runs BEFORE the guard of the transporters, so the guard works on the
values that are STORED.

**The tests** (the nine cases: three spaces, a tab, a newline, a CRLF, a no-break space, a zero width space, a
byte order mark, a mix of them and an empty string - every case is proved FOUR times: the INSERT stores NULL, the
UPDATE of a real schedule stores NULL, a confirmation by ANOTHER user (finance or management) is stored and the
request is consumed):

| rule | test | result |
|---|---|---|
| a blank payment schedule is stored as MISSING (NULL) on the INSERT and on the UPDATE | `P3R1-9` (36 assertions) | green |
| the confirmation of the MISSING schedule by another user succeeds (the confirmation is stored) and the request is consumed | `P3R1-9` | green |
| the POSITIVE CONTROL: a real schedule ('Net 30') is stored unchanged and it confirms | `P3R1-9` | green |
| a change of a real schedule to a blank one stores MISSING and clears the confirmation that belonged to the old schedule | `P3R1-9` | green |
| the schedule of the transporter of the plan test is MISSING and it may be confirmed | `P3-04n` | green - the test CHANGED (it asserted the refusal that Herman removed) |

**The tests that the decision changed**

| test | what it asserted before | what it asserts now |
|---|---|---|
| `P3R1-9a` .. `P3R1-9d` | a blank schedule may NOT be confirmed (the refusal) and a real schedule is confirmed | the 36 assertions of the block: a blank schedule is stored as MISSING and it confirms; a real schedule is stored unchanged and it confirms |
| `P3-04n` | a blank payment schedule can NOT be confirmed (the confirmation is refused and nothing is stored) | a blank payment schedule MEANS a MISSING one: it is stored as NULL, it may be confirmed and the request is consumed |

`P3R1-Y1` (a missing schedule confirms) needed NO change: it is green before and after the migration.

**Before and after (15r) of the decision**

```
before the fix (the new tests against the old code):
SUMMARY: planned=862 passed=825 failed=37

after the fix:
SUMMARY: planned=862 passed=862 failed=0
RESULT: PASS
```

**The counts** - the suite has 862 assertions now: the 739 of the old suite (one assertion more in
`tests/11_pr2_should_fixes.sql` - the new `P2-03c2`), the 87 of `tests/20_pr3_review_r1.sql`, the 22 of
`tests/21_pr3_cancelled_lock.sql`, the 11 of `tests/upgrade.sh` and the 3 closure races of `tests/concurrency.sh`.

**The proof (15r), after the last code commit**

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
e38b690ad6132491572d4b135e95a415bf6eb33f
psql:supabase/migrations/20261122090000_workflow_guards.sql:475: NOTICE:  trigger "git_overrides_trg_guard" for relation "public.git_overrides" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:54: NOTICE:  constraint "legs_status_check" of relation "legs" does not exist, skipping
psql:supabase/migrations/20261122090100_constraints_and_audit.sql:89: NOTICE:  trigger "audit_log_trg_append_only_truncate" for relation "public.audit_log" does not exist, skipping

SUMMARY: planned=862 passed=862 failed=0
RESULT: PASS
```

## Review round 2 (Dennis, head ebd19d8)

**The verdict of Dennis**: FAIL with six must-fixes (N1, N2, N3, N4, N5, N6) - every one of them reproduced by
him on his own scratch clusters.  The fixes are in ONE new migration,
`supabase/migrations/20261122100700_pr3_review_r2.sql` - the migrations of PR3 were then **8** (100000, 100100,
100200, 100300, 100400, 100500, 100600, 100700), the owner review of N2 (cycle 2) added the ninth (100800) and the
owner review of N2 (cycle 3) added the tenth (100900).

**The commits of the round**

| commit | what it is |
|---|---|
| `687a853` | the failing tests of the round 2 (the tests FIRST): `tests/22_pr3_review_r2.sql` (34 assertions), the races `P3R2-C4`/`P3R2-C5` in `tests/concurrency.sh` and the upgrade fixtures `P3R2-6x` in `tests/upgrade.sh` |
| `4aaf605` | two assertions of the failing tests that proved nothing (P3R2-1f and P3R1-C3) |
| `6bf2f2e` | the fixes of the must-fixes N1, N2, N3, N4 and N6 (the migration) and the two fixtures of the old tests that followed N1 |
| `c930ae0` | **the owner review of N2 (cycle 2), the tests FIRST**: `tests/22_pr3_review_r2.sql` P3R2-2r .. P3R2-2ao (24 new assertions, the file 34 -> 58), the three pre-PR3 tests whose override covers a raise now name the value they raise to and the PR1 test "a management override lets the blocked assignment through" is the loophole itself |
| `c82b351` | **the owner review of N2 (cycle 2), the fix**: `supabase/migrations/20261122100800_pr3_r2_override_binding.sql` - the migrations of PR3 are now **9** (100000, 100100, 100200, 100300, 100400, 100500, 100600, 100700, 100800) |
| `c82063c` | **the owner review of N2 (cycle 3), the tests FIRST**: `tests/08_git.sql` test 20b (the PR1 behaviour WITH binding, 5 new assertions) and `tests/22_pr3_review_r2.sql` P3R2-2ap .. P3R2-2bb (13 new assertions, the file 58 -> 71), and P3R2-2d is updated (the client may now name the truck AND the value AND the day) - **13 red** on `dc7fe03` |
| `c9c3cc5` | **the owner review of N2 (cycle 3), the fix**: `supabase/migrations/20261122100900_pr3_r2_override_named_grant.sql` - the migrations of PR3 are now **10** (100000, 100100, 100200, 100300, 100400, 100500, 100600, 100700, 100800, 100900) |

### The six must-fixes

| # | the root cause (one line) | the fix | the tests | before -> after |
|---|---|---|---|---|
| **N1** | `private.legs_delivered_lock()` fires on the UPDATE and the DELETE ONLY: the INSERT path checked neither the status of the leg nor the three `git_snapshot_*` columns, so a leg could be born `delivered` (or `cancelled`) with a FORGED snapshot (99 999 999) that carried a raise of the value of the load | `private.legs_insert_guard()` - a BEFORE INSERT guard of the legs: a leg may not be born closed, an insert that carries one of the three snapshot columns is refused and the three are NULL on every insert (the snapshot is taken at the close and re-taken on a swap).  The refusal of a new leg on a CLOSED load is already there (`private.legs_no_new_leg()` of 100300) and it is kept | `P3R2-1a` .. `P3R2-1k` (11 assertions, `tests/22_pr3_review_r2.sql`) | 7 red -> green |
| **N2** | an override was a PRESENCE FLAG and not a BINDING: `private.delivered_leg_git_check()` returned early when ANY row of `public.git_overrides` existed for the leg and the check of the closed load skipped the leg as well - one override (600k on a 500k-cover truck) carried a swap onto a truck without a policy, a raise to 50M and a move of the date by 400 days.  **The owner review of cycle 2 found that the fix of cycle 1 was still a GIT loophole**: `private.git_override_covers()` let ANY value through when the granted value was under the cover of the snapshot OR when the leg had NO snapshot at all - and the snapshot of a leg is taken at the CLOSE, so on every OPEN load an override covered ANY higher value; and `granted_vehicle_id is null` (a grant of a leg WITHOUT a truck) covered ANY truck that was assigned later.  The root cause of that: `granted_value_zar` was SERVER-SET from the value of the load at the insert, so an override could never pre-approve a higher value - the fix of cycle 1 WEAKENED the amount rule instead of fixing the model.  **The owner review of cycle 3 found that the fix of cycle 2 took a PR1 feature away**: the guard of the grant took every one of the three values from the leg and from the load AT THE MOMENT OF THE GRANT, so an override could never PRE-APPROVE a truck (or a day) that is not on the leg yet - the grant of a leg WITHOUT a truck stores `granted_vehicle_id = null` and it covers no truck at all, so the short-cover truck could not be assigned without a grant that named it (the chicken-and-egg of the PR1 test "a management override lets the blocked assignment through").  The root cause of that: the SERVER owned the three values completely, so the client could not say WHAT it was approving - and an approval is a statement about a state that is not there yet | a row of `public.git_overrides` records what it was GRANTED FOR - `granted_vehicle_id`, `granted_delivery_date` (the SERVER's: taken from the leg at the grant, the values of the client are overwritten) and `granted_value_zar` (the cargo value that the management APPROVES: the client MAY name it, the server stores the value of the load when the client names none) - all three are FROZEN afterwards; the existing rows are backfilled at the upgrade.  ONE shared function `private.git_override_covers(p_leg_id, p_vehicle_id, p_value, p_delivery_date)` decides whether an override covers a leg, and it has NO exception: the leg is on the truck of the grant (a grant of a leg without a truck does NOT cover a truck that is assigned later) AND the leg delivers on the day of the grant AND the value of the load is at most the granted value.  EVERY place that honours an override uses it (`private.git_check_leg`, `private.delivered_leg_git_check`, `private.loads_delivered_lock`).  A CHECK constraint: the granted value may not be negative and it may not be infinite.  **The design of the cycle 3**: the management MAY name each of the three values of the grant on the insert - the truck (it has to be a truck that EXISTS), the cargo value and the day - and a column that the client does NOT name is filled by the SERVER from the leg and from the load at the moment of the grant; the rule of the cover does NOT change (`private.git_override_covers()` is not touched by the cycle 3) | `P3R2-2a` .. `P3R2-2q` (17 assertions) and `P3R2-2r` .. `P3R2-2ao` (24 assertions, the owner review of cycle 2) and `P3R2-2ap` .. `P3R2-2bb` (13 assertions, the owner review of cycle 3) + the test 20b of `tests/08_git.sql` (5 assertions) | 15 red -> green, 14 red -> green in the cycle 2 and 13 red -> green in the cycle 3 |
| **N3** | `private.loads_delivered_lock()` kept its OWN copy of the GIT rule and compared only the cover of the snapshot: it never compared the EXPIRY of the snapshot with the delivery date of the leg (the backfill of the pre-PR3 data can leave such a snapshot) | ONE shared function `private.git_check_leg_cover(p_leg_id, p_delivery_date, p_value)` judges the cover of the snapshot (it is present, its expiry is not before the delivery date, the value is under the cover) and BOTH the leg path and the load path use it - the duplicate cover-only copy is GONE and a NULL snapshot fails closed | `P3R2-3a` .. `P3R2-3f` (6 assertions) + the upgrade fixture (a pre-PR3 delivered load whose policy expires before the delivery date) | 2 red + 1 red in the upgrade -> green |
| **N4** | `private.compliance_document_guard()` read the transporter of the vehicle (or of the driver) WITHOUT a row lock: under READ COMMITTED a concurrent move and a concurrent insert of a document BOTH committed and the document landed on the OLD transporter | the guard takes a ROW LOCK on the vehicle (and on the driver) BEFORE it reads the transporter - `FOR SHARE` (it conflicts with the `FOR NO KEY UPDATE` of a move, so the move and the document are serialised); the move guard re-checks the documents AFTER its own row lock (every statement of a plpgsql function takes a fresh snapshot under READ COMMITTED) | `P3R2-C4` and `P3R2-C5` (`tests/concurrency.sh`, both race orders, the order is proven and never slept on) | 2 red -> green |
| **N5** | the tests of the review round 1 asserted nothing: `P3R1-1` never set the flag `tms.delivering` and `P3R1-C3` ran the cover cut as the operations user (which has no vehicle UPDATE policy - 0 rows, the race never ran) | a fix of the TESTS (no migration): the flag is set in the same transaction as the edit, the cover cut runs as administration and the stored state is asserted.  The proof of red on the pre-fix code is in `docs/test-run-pr3-r2-n5-old-code.txt` (the scratch DBs of `c4d87cd`) | `P3R1-1` and `P3R1-C3` | green, with the proof of red on the old code |
| **N6** | the migration 100600 normalises only the NEW writes and has NO backfill (and the upgrade test stopped at 100500): a legacy blank payment schedule (a tab, a no-break space) stayed blank after the upgrade and could not be confirmed any more | the ONE line backfill `update public.transporters set payment_schedule = null where payment_schedule is not null and private.visible_text(payment_schedule) = ''` - the SAME blank test as 100600.  An EXISTING CONFIRMATION on such a row is CLEARED by the rule of the guard of the transporters ("a changed payment schedule has to be confirmed again"): the confirmation of a blank schedule was never a confirmation of a schedule.  A row with a REAL schedule is not touched and keeps its confirmation | the upgrade fixtures `P3R2-6x` (`tests/upgrade.sh`: six legacy blank schedules, the confirmation by finance, the confirmation by management and the real schedule as the positive control) | 4 red -> green |

### The owner review of N2 (cycle 2): an override covers only its own truck, its own value and its own day

**The finding of the owner (Tommy, of the fix of cycle 1)**: the fix of cycle 1 was still a GIT loophole.  The
amount of an override was reconciled against the cover of the snapshot of the leg
(`granted_value_zar <= git_snapshot_cover_limit_zar`), and the leg has NO snapshot while the load is open (the
snapshot is taken at the close).  So on every open load an override covered ANY higher value, and a grant of a leg
WITHOUT a truck (`granted_vehicle_id is null`) covered ANY truck that was assigned later.  Both contradict the N2 of
Dennis and the "no GIT loopholes" of Herman: an override is granted for the EXACT truck, the EXACT cargo value and
the EXACT day - a truck swap, a truck assigned, a higher value or a moved day needs a FRESH override.

**The root cause of the finding**: `granted_value_zar` was SERVER-SET from the value of the load at the insert, so
an override could never pre-approve a higher value.  To keep `P3-06p`, `P3R1-3e` and `P3R1-X15b` green, the fix of
cycle 1 weakened the amount rule instead of fixing the model.

**The design of the owner** (the migration `20261122100800_pr3_r2_override_binding.sql`):

* `granted_value_zar` is the cargo value that Management **APPROVES**: the client MAY name it on the insert (a
  number of at least 0 and finite); when the client names none, the server stores the value of the load.  It is
  **frozen** after the insert;
* `granted_vehicle_id` and `granted_delivery_date` stay the **server's**: they are taken from the leg at the moment
  of the grant (the values of the client are overwritten) and they are frozen;
* an override covers a leg **only while** the leg is on the truck of the grant (a grant of a leg without a truck does
  **not** cover a truck that is assigned later) **and** the leg delivers on the day of the grant **and** the value of
  the load is at most the granted value.  **No other exception**: where the override does not cover, the ordinary GIT
  rule applies and it refuses;
* ONE shared function decides it (`private.git_override_covers()`) and every place that honours an override uses it
  (`private.git_check_leg` of the open leg, `private.delivered_leg_git_check` of the management edit of a closed leg
  and `private.loads_delivered_lock` of the closed load);
* a CHECK constraint on `public.git_overrides`: the granted value may not be negative and it may not be infinite.

**The tests of the cycle 2** (`tests/22_pr3_review_r2.sql`, P3R2-2r .. P3R2-2ao - 24 new assertions, the file 34 ->
58):

| # | what it proves |
|---|---|
| 4a (P3R2-2r .. P3R2-2u) | the open load, the truck covers 500 000, the grant names 600 000 - the raise to 600 000 is allowed, the raise to 600 001 is **refused** and the value is unchanged (the loophole: an open leg has no snapshot) |
| 4b (P3R2-2v .. P3R2-2x) | the open load whose value is above the cover, the grant names no value - the server stores the value of the load and every raise above it is refused |
| 4c (P3R2-2y .. P3R2-2ae) | the leg WITHOUT a truck - the grant records no truck, the assignment of a truck is **refused**, the truck goes onto the leg the ordinary way and a FRESH override (that truck, that value, that day) carries the raise |
| 4d (P3R2-2af .. P3R2-2ai) | the closed load, the cargo was within the cover at the grant - the raise above the granted value and above the cover is refused and a fresh override that names 600 000 carries the raise |
| 4e (P3R2-2aj .. P3R2-2ao) | the granted truck and the granted day may not be changed and a named value may not be negative |

**The tests that were touched** (one line each, no assertion was deleted):

* `tests/22_pr3_review_r2.sql` **P3R2-2d**: the client may now name the **value** of an override - the truck and the
  day part of the assertion is **not** weakened (the server still owns them);
* `tests/08_git.sql` **test 20**: the PR1 premise "a management override lets the blocked assignment through" **is
  the loophole** (a grant of a leg without a truck carried the assignment of any truck) - the assertion now says that
  the assignment is refused and that the leg stays without a truck, with the positive control (the truck goes onto the
  leg the ordinary way and a FRESH override of that leg carries the raise of the cargo value);
* `tests/18_pr3_delivered_lock.sql` **P3-06p**: the override names `granted_value_zar = 600000` - the value it then
  raises to (the premise of the test changed by N2);
* `tests/20_pr3_review_r1.sql` **P3R1-3e**: the override names `granted_value_zar = 500000` - the value it then
  raises to;
* `tests/21_pr3_cancelled_lock.sql` **P3R1-X15b**: the override names `granted_value_zar = 2000` - the value it then
  raises to.

### The owner review of N2 (cycle 3): an override names the truck, the value and the day that it approves

**The finding of the owner (Tommy, of the fix of cycle 2)**: the fix of cycle 2 took every one of the three values
of the grant from the leg and from the load AT THE MOMENT OF THE GRANT, so an override could never PRE-APPROVE a
truck (or a day) that is not on the leg yet.  Two things broke with it:

* the **PR1 behaviour was gone**: "a management override lets the blocked assignment through" (the test 20 of
  `tests/08_git.sql`).  After cycle 2 the grant of a leg WITHOUT a truck stores `granted_vehicle_id = null` and it
  covers no truck at all, and the short-cover truck can not be assigned without a grant that names it - a
  chicken-and-egg that no client could get out of;
* a grant could not name the day that it approves either, so the move of a delivery date was only possible while the
  ordinary GIT rule allowed it.

**The root cause of the finding**: the SERVER owned the three values completely, so the client could not say WHAT
it was approving - and an approval is a statement about a state that is not there yet.

**The design of the owner** (the migration `20261122100900_pr3_r2_override_named_grant.sql`):

* the management MAY name **each** of the three values of the grant on the insert:
  * `granted_vehicle_id` - the truck that the grant approves.  It has to be a truck that **EXISTS** (the check is
    in the guard; the message of the refusal does not say "does not exist", because that is the message of a
    MISSING OBJECT and `tap.p3_refused` treats such an error as a statement that never reached the rule under test);
  * `granted_value_zar` - the cargo value that the grant approves (it may not be negative and it may not be infinite
    - the CHECK constraint of 100800);
  * `granted_delivery_date` - the day that the grant approves;
* a column that the client does **NOT** name is filled by the **SERVER** from the leg and from the load at the
  moment of the grant: the truck of the leg, the value of the load and the day of the leg.  A grant of a leg
  WITHOUT a truck therefore still covers **no truck at all**;
* all three stay **FROZEN** after the insert - they are what was granted, not a field that anybody may move;
* **THE RULE OF THE COVER DOES NOT CHANGE**: `private.git_override_covers()` is not touched by this migration - the
  leg is on the truck of the grant AND the leg delivers on the day of the grant AND the value of the load is at most
  the granted value.  **No other exception**: where the override does not cover, the ordinary GIT rule applies and it
  refuses.  Every place that honours an override uses that one shared function;
* the rows that are **already there** keep their binding - they were granted for that state and they cover that
  state.

**The tests of the cycle 3** (`tests/22_pr3_review_r2.sql`, P3R2-2ap .. P3R2-2bb - 13 new assertions, the file 58 ->
71, and the test 20b of `tests/08_git.sql` - 5 new assertions, that file 56 -> 61):

| # | what it proves |
|---|---|
| 20b of `tests/08_git.sql` | **the PR1 behaviour WITH binding**: the management grants an override that NAMES the short-cover truck T -> the assignment of T is allowed (the ordinary rule refuses it: 600 000 against a cover of 500 000) and the assignment of a DIFFERENT short-cover truck T' with that grant is refused.  The existing assert (a grant of a leg without a truck does not carry a truck that is assigned later) is kept |
| 5a (P3R2-2ap .. P3R2-2au) | the **named truck** on a CLOSED load (the switch is on and the edit carries a reason): the swap onto the named truck is allowed, the swap onto another truck is refused, the leg stands on the truck of the grant and the granted truck may not be changed |
| 5b (P3R2-2av) | the grant that names **nothing**: the server fills the truck of the leg, the value of the load and the day of the leg |
| 5c (P3R2-2aw .. P3R2-2az) | the **named day**: the grant names the fifth day (the policy of the truck expires on the fourth day) -> the move to the named day is allowed, the move to the day after it is refused and the day of the leg is unchanged |
| 5d (P3R2-2ba .. P3R2-2bb) | the grant that names a truck that **does not exist** is refused and nothing is stored |

**The tests that were touched** (one line each, no assertion was deleted):

* `tests/22_pr3_review_r2.sql` **P3R2-2d**: the client may now name the **truck**, the value AND the day of the
  grant - the premise of N2 changed (the grant is a statement about a state that is not there yet) - and every other
  assert of it is kept;
* `tests/08_git.sql` **test 20**: the PR1 behaviour is restored **WITH binding** - the grant that names the truck
  carries the assignment of that truck and of that truck only.  The assert of the cycle 2 ("a grant of a leg without
  a truck does not carry a truck that is assigned later") is kept.

### The two fixtures of the old tests that followed N1

No assertion was weakened, skipped or deleted.  Two SETUPS of the old tests created a leg that was born closed
and the must-fix N1 refuses that:

* `tests/11_pr2_should_fixes.sql`, `P2-11c`: the assertion of the PR2 round expected a leg to be born
  `delivered` and `cancelled` - it now covers the two OPEN statuses (they are still accepted) and the REFUSAL
  of the two closed ones (they are refused and they are not stored);
* `tests/21_pr3_cancelled_lock.sql`: the fixture created the delivered leg of L7 as a leg that was born
  `delivered` - the fixture now creates it OPEN and the SERVER closes it (the same path as the close of a load).

### The should-fixes of the round 2

**Done**

| # | what | the result |
|---|---|---|
| S2 | the timestamp fallback of `P3R1-C1` (the `B_TS`/`A_TS` comparison) is dropped: "leg delivered + a new date" is a consistent serial outcome by construction | the outcomes 1-3 stay, without any clock comparison - the race is no longer flaky (`P3R1-C1` is green in four runs of the round 2, and the 40-round stress run of the round 1 is no longer needed) |
| S3 | `P3R1-7d` asserted with an OR - it is split into one assertion per field | four assertions, one per field |
| S4 | the RED run of the upgrade test showed only that the migration was missing | the upgrade fixture of the round 2 shows the OLD behaviour: the legacy blank schedules are still blank after the upgrade and the confirmation of finance and of management is refused (`P3R2-6x`, red before the fix) |

**Skipped (with the reason)**

| # | what | the reason |
|---|---|---|
| S1 | Hermes reads the new customer columns (VAT, address, registration) | business data - Herman's call, note only |
| S5 | the policy history (`git_policy_start`) | accepted for a later PR (the snapshot is taken at the close) |
| S6 | the real Supabase Storage checks (the owner of `storage.objects`, the effect of the REVOKEs on the real project, the policies of the platform, an upload, a read, an update and a delete per role) | after the merge, read only, with Herman's OK - the build project is test-only |

The should-fix "the scope of an override after a swap" of the round 1 is **not** skipped any more: it is the
must-fix N2 above.

### The deadlock of P3R1-C1

**Accepted by Dennis** (KISS, it fails closed): one side gets the deadlock error and its whole transaction rolls
back, there is no partial state and no lock bypass, and retrying the loser succeeds.  There is no cheap
consistent lock order inside the trigger design - the leg UPDATE locks the leg row before the BEFORE trigger can
lock the load and the close locks the load and then the legs.  A real fix needs a controlled entry point that
locks the load first.

### The counts

The suite has **954** assertions: the 297 of the files 01 to 12 (PR1 and PR2 - `tests/08_git.sql` has 61 of them,
because the override of a leg without a truck does not carry the assignment of a truck any more, the test 20 of that
file carries the positive control of the new design and the test 20b carries the PR1 behaviour WITH binding), the
630 of PR3 (the files 13 to 22: 59 + 259 + 31 + 17 + 49 + 26 + 6 + 90 + 22 + 71), the 10 races of
`tests/concurrency.sh` and the 17 of `tests/upgrade.sh`.

### Before and after (15r) of the round 2

```
before the fixes (the new tests against the code of ebd19d8):
SUMMARY: planned=907 passed=875 failed=32
RESULT: FAIL

after the fixes:
SUMMARY: planned=907 passed=907 failed=0
RESULT: PASS
```

The full output of the after run is in `docs/test-run-pr3-r2-after.txt`.

**The owner review of N2 (cycle 2)** - the tests first (`c930ae0`), the fix second (`c82b351`):

```
before the fix of the cycle 2 (the new tests against the code of d965f71):
SUMMARY: planned=936 passed=922 failed=14
RESULT: FAIL

after the fix of the cycle 2:
SUMMARY: planned=936 passed=936 failed=0
RESULT: PASS
```

The full output of the two runs is in `docs/test-run-pr3-r2-override-before.txt` and
`docs/test-run-pr3-r2-override-after.txt`.  The 14 red assertions are the loophole itself (the raise of an open
load above the granted value, the assignment of a truck to a leg with a grant of a leg without a truck) and the
design change (the client may name the granted value).

**The owner review of N2 (cycle 3)** - the tests first (`c82063c`), the fix second (`c9c3cc5`):

```
before the fix of the cycle 3 (the new tests against the code of dc7fe03):
SUMMARY: planned=953 passed=941 failed=13
RESULT: FAIL

after the fix of the cycle 3:
SUMMARY: planned=954 passed=954 failed=0
RESULT: PASS
```

The full output of the two runs is in `docs/test-run-pr3-r2-named-before.txt` and `docs/test-run-pr3-r2-after.txt`.
The 13 red assertions are the PR1 behaviour with binding (the assignment of the named truck), the design change
(the client may name the truck AND the day), the named day on a closed and on an open load and the refusal of a
grant that names a truck that does not exist.  (The plan of `tests/08_git.sql` was corrected from 60 to 61 with
the fix commit - that file has 61 assertions - so the plan of the before run reads 953 while it produced 954 result
lines: 941 passed and 13 failed.)

**The proof (15r), after the last code commit** (`c9c3cc5` - the description is a document, the code is that
commit):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
c9c3cc517f3a9a7bb77a1b62a8c2ba9b085cbcfb

SUMMARY: planned=954 passed=954 failed=0
RESULT: PASS
```

**The extra runs of the round 2** (three full runs and one with the timezone of the runner forced to UTC - the
dates of the GIT rules are the dates of Johannesburg, so a run in UTC has to be green as well):

```
SUMMARY: planned=907 passed=907 failed=0
RESULT: PASS

SUMMARY: planned=907 passed=907 failed=0
RESULT: PASS

SUMMARY: planned=907 passed=907 failed=0
RESULT: PASS

PGTZ=UTC bash scripts/test.sh:
SUMMARY: planned=907 passed=907 failed=0
RESULT: PASS
```

**The extra runs of the owner review of N2 (cycle 2)** (two more full runs and one with the timezone of the runner
forced to UTC - after the fix of the cycle 2):

```
SUMMARY: planned=936 passed=936 failed=0
RESULT: PASS

SUMMARY: planned=936 passed=936 failed=0
RESULT: PASS

PGTZ=UTC bash scripts/test.sh:
SUMMARY: planned=936 passed=936 failed=0
RESULT: PASS
```

**The extra runs of the owner review of N2 (cycle 3)** (two more full runs and one with the timezone of the runner
forced to UTC - after the fix of the cycle 3):

```
SUMMARY: planned=954 passed=954 failed=0
RESULT: PASS

SUMMARY: planned=954 passed=954 failed=0
RESULT: PASS

PGTZ=UTC bash scripts/test.sh:
SUMMARY: planned=954 passed=954 failed=0
RESULT: PASS
```

## Review round 3 (Dennis, head 3a3736b)

**Verdict of Dennis: FAIL - two must-fixes (M1, M2) and the leg-count rule of the loads, which is outside PR3.**
The two must-fixes and the leg-count rule are fixed here, together with the should-fix S2. The fixes live in ONE new
migration - `supabase/migrations/20261122101000_pr3_review_r3.sql` - and the tests live in ONE new file -
`tests/23_pr3_review_r3.sql` (plus the fixture of the should-fix S1 in `tests/upgrade.sh`).

### The three fixes

| Fix | Root cause | The fix | The tests | Before -> after | The commits |
|---|---|---|---|---|---|
| **M1** - closing or cancelling a load AND changing its value in ONE UPDATE skipped every GIT check | The GIT re-check of the value is SPLIT across two triggers with complementary early exits: `private.loads_guard()` skips it when the NEW status is closed (the loop filters `new.status not in ('cancelled','delivered')`, `20261122090300_review_r1.sql:136-146`) and `private.loads_delivered_lock()` returns early when the OLD status is open (`20261122100700:385-388`). ONE statement that closed (or cancelled) a load and changed its value was checked by NEITHER: the load was delivered with a value that no policy covered and the snapshot of its leg was the cover of the truck (Dennis, p3r2d K1/K1c: 600 000 on a 500 000 cover, 9 000 000 on a cancel) | The re-check runs whenever the OLD status is OPEN (not in `private.locked_statuses()`), whatever the NEW status is, leg by leg and through the shared check `private.git_check_leg()` - so an override that covers the leg still lets the close through and the snapshot that is taken at the close is the snapshot of a value that passed | `P3R3-1a` .. `P3R3-1p` (the refused close and the refused cancel as operations and as management with the switch on and a reason, the stored state, the snapshot, the close WITH a matching override, the passing control and the value-only raise that stays refused) | `P3R3-1a` .. `P3R3-1i` and `P3R3-1k` RED (the loophole is open on `3a3736b`) -> GREEN. **CORRECTED in the round 4: `P3R3-1j` was NOT red** - it was GREEN before the fix (it is the control of `1f`/`1g`: a raise of the value ALONE is refused by the ordinary cover rule, with or without the fix) | `247a719` (tests) and `3b66916` (the fix) |
| **M2** - an override survived a later POLICY change of the granted truck | An override binds the truck, the value and the day, but NOT the policy it was granted against, and on the policy-change path `private.vehicles_guard()` -> `private.git_check_leg()` returns as soon as `private.git_override_covers()` matches, BEFORE the new policy is read (`20261122100700:477-480`). A grant of 600k on a 500k truck survived the removal of the policy, the cut of the cover and the move of the expiry (Dennis, p3r2c/p3r2a N2pc): the load was delivered with NO insurance at all | The choice of the owner (KISS): the SERVER stores the policy of the granted truck on the grant - `granted_policy_number`, `granted_cover_limit_zar`, `granted_policy_expiry` - at the moment of the grant (the values of the client are overwritten, the three are frozen afterwards and the rows that are already there are backfilled from the current policy of their truck). `private.git_override_covers()` honours an override ONLY while the CURRENT policy of that truck is `IS NOT DISTINCT FROM` the stored one (the number, the cover AND the expiry). Any policy change voids the override and a fresh grant is needed | `P3R3-2a` .. `P3R3-2u` (the stored policy of the grant, the four refused policy changes - the removal, the cut of the cover, the move of the expiry and the change of the number only - the state after each refusal, the positive control of the close and of the management edit, the voided override that does NOT carry a later management edit of the closed load and the fresh grant after the policy change) | `P3R3-2a` .. `P3R3-2i`, `2q`, `2r`, `2t` RED (the grant survives every policy change on `3a3736b`) -> GREEN | `247a719` (tests) and `3b66916` (the fix) |
| **the leg-count rule (outside PR3)** - a 2-leg LC could go draft -> delivered | The rule that an LC needs exactly one leg and that an ML needs at least two runs ONLY on the way to `active` (`20261122090300_review_r1.sql:95-104`), so a load that left `draft` by another route skipped it | The SAME rule runs on every move out of `draft` into `active` or `delivered` - and NOT on `cancelled` (a cancellation is always possible) | `P3R3-3a` .. `P3R3-3l` (the refused 2-leg LC, the refused load with no leg, the LC with exactly one leg that is delivered, the refused ML with one leg and the two cancellations that stay possible) | `P3R3-3a`, `3b`, `3g`, `3h`, `3k`, `3l` RED (the rule is skipped on `3a3736b`) -> GREEN | `247a719` (tests) and `3b66916` (the fix) |

### The should-fixes of the round 3

| Should-fix | What was done | Why |
|---|---|---|
| **S1** - the upgrade fixture of an already-confirmed blank schedule | DONE - `tests/upgrade.sh` writes a legacy row with a blank schedule that was ALREADY confirmed before the upgrade, and two new assertions: the confirmation is CLEARED by the upgrade (the blank became a MISSING schedule, so the schedule changed) and the row is CONFIRMABLE AGAIN (finance approves its own request, the confirmation is stored and the request is consumed). The plan of the upgrade test is 19 | The verification of Dennis was correct: the confirmation is cleared, but there was no fixture that proved it |
| **S2** - a grant may name a truck of another transporter | DONE - the grant is refused AT THE GRANT TIME by the guard of the grant: the truck that the grant names has to belong to the transporter of the leg (or to the transporter of the load, when the leg itself has none) | The grant is stored and the later assignment is refused by the transporter rule - the refusal belongs at the grant |
| **S3** - a value DECREASE is refused on a closed leg whose snapshot expires before the delivery | SKIPPED (as Tommy listed it) - the rule fails closed, no change | A note only |
| **S4** - the process: the tests of the round 2 changed inside the fix commit | DONE (as Tommy listed it) - the tests of the round 3 are in their own commit (`247a719`, the tests) and the fix commit carries NO test change. The fixture of the should-fix S1 is a second tests-only commit, still BEFORE the fix commit | The rule of the house: the tests come first |
| **S5** - `docs/test-run-pr3-r2-named-before.txt` reports `planned=953` while the committed tests plan 954 | EXPLAINED - **the old explanation of the round 3 was WRONG** (Dennis is right), the old proof is NOT edited | **The real reason:** the run was captured from a WORKING TREE whose `tests/08_git.sql` still carried the STALE plan line `-- plan: 60` while the file already held its 61 assertions - the run printed **61 result lines** for that file (941 passed + 13 failed = 954 result lines, one MORE than the planned 953). The runner takes the plan from the FIRST line of the file, so the total was under-counted by exactly one. The plan line was corrected to 61 BEFORE the tests-first commit `c82063c` (that commit changed the plan of `tests/08_git.sql` from 56 to 61), so the committed blob `bd3ab63` is consistent (61 planned = 61 produced) in `c82063c`, in `c9c3cc5` and at the head. The proof file is a historical record and it is left exactly as it was; the count of the round 2 is 954/954 |
| **S6 (carried)** - Hermes reads the new customer VAT and address columns, the policy history, the real Storage | SKIPPED (as Tommy listed it): Hermes and the VAT/address columns are Herman's, the policy history comes with a later PR and the real Storage is checked after the merge | Out of PR3 |

### The migrations and the counts

- The migrations of PR3 are now **11**: `100000`, `100100`, `100200`, `100300`, `100400`, `100500`, `100600`, `100700`,
  `100800`, `100900` and the new `101000` (`20261122101000_pr3_review_r3.sql`). The nine migrations of PR1 and PR2
  (`20261121090000` .. `20261121090400` and `20261122090000` .. `20261122090300`) are untouched, and NO committed
  migration file was edited.
- The new migration adds three columns to `public.git_overrides` (`granted_policy_number`, `granted_cover_limit_zar`,
  `granted_policy_expiry`), backfills them from the current policy of the truck of every grant that is already there
  and replaces three functions: `private.loads_guard()` (M1 and the leg-count rule), `private.git_overrides_
  granted_guard()` (the stored policy of the grant, the frozen columns and S2) and `private.git_override_covers()`
  (the policy binding). Every function is SECURITY DEFINER with `set search_path = ''`, every relation is named with
  its schema and the privileges are stated explicitly - no application role (anon included) may execute a function of
  the private schema.
- The counts of the round 3: the tests-first commit `247a719` plans **1009** assertions (the suite of `3a3736b` plans
  954 and the round 3 adds 53 in `tests/23_pr3_review_r3.sql` and 2 in `tests/upgrade.sh`).

### The proof (15r) of the round 3

**The proof (15r) of the round 3**, after the last code commit (`3b66916` - the description is a document, the code
is that commit):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
3b66916243937f1483e5c7b2409317d3a07d9f56

SUMMARY: planned=1009 passed=1009 failed=0
RESULT: PASS
```

**Before the fix** (the tests of `247a719` on the code of `3a3736b` - `docs/test-run-pr3-r3-before.txt`):

```
SUMMARY: planned=1009 passed=979 failed=30
RESULT: FAIL
```

**After the fix** (the same tests on the code of the fix commit - `docs/test-run-pr3-r3-after.txt`):

```
SUMMARY: planned=1009 passed=1009 failed=0
RESULT: PASS
```

**The extra runs of the round 3** (two more full runs and one with the timezone of the runner forced to UTC - the
dates of the GIT rules are the dates of Johannesburg, so a run in UTC has to be green as well):

```
SUMMARY: planned=1009 passed=1009 failed=0
RESULT: PASS

SUMMARY: planned=1009 passed=1009 failed=0
RESULT: PASS

PGTZ=UTC bash scripts/test.sh:
SUMMARY: planned=1009 passed=1009 failed=0
RESULT: PASS
```

## Review round 4 (Dennis, head 4cab289)

**Verdict of Dennis: FAIL on ONE must-fix (T - the truckless-leg GIT gap, the repros p3r3b and p3r3d); the pre-existing overrides went to Max (the "upgrade backfill" question of the should-fix S1).**
The must-fix T and Max's decision are fixed here, together with the should-fix S2. The fix lives in ONE new migration -
`supabase/migrations/20261122101100_pr3_review_r4.sql` - and the tests live in ONE new file -
`tests/24_pr3_review_r4.sql` (plus the upgrade path in `tests/upgrade.sh`).

### The must-fix T - a leg needs a truck once its load is active

**The root cause:** `private.git_check_leg()` returns **EARLY** when the leg has no truck (`20261122100700:472-475`:
"no vehicle assigned: nothing to check") and **no rule stopped a leg from losing its truck**. The state "an active load
with a leg without a truck" was therefore reachable, and every check that reads the legs of a load (the GIT re-check of
the value, the close of the load) **SKIPPED** that leg: a load was raised to R9M and delivered or cancelled with no truck
and an EMPTY insurance snapshot (Dennis, p3r3b and p3r3d).

| Rule (the design of the owner: Herman/Dennis/Max via Tommy) | The fix | The tests | Before -> after |
|---|---|---|---|
| **(a)** the truck of a leg may not be **cleared** once its load is active or closed - a **swap** to another truck stays allowed and is checked as before | `private.legs_guard()` refuses the clearing for EVERY role (management with the switch included); the load is read and the rule fires before the GIT check | `P3R4-1a` .. `P3R4-1d` (as operations and as management, the leg is unchanged) | RED on `4cab289` -> GREEN |
| **(b)** no move to **delivered** (from `draft` or from `active`) while any leg of the load has no truck | `private.loads_guard()` refuses the move to `delivered` while a leg of the load has no truck | `P3R4-3a` .. `P3R4-3d` (p3r3d: the draft with a truckless leg, at 9 000 000 and at a low value) | RED on `4cab289` -> GREEN |
| **(c)** `draft` -> `active` needs a truck on every leg | the rule of the activation of `101000` is KEPT (the activation refuses a leg without a vehicle) | `P3R4-4a`, `P3R4-4b` | **GREEN on `4cab289` already** - see the finding below |
| **(d)** a leg without a truck may not be **inserted** onto an active load | `private.legs_guard()` refuses the insert of a leg without a truck onto an active load | `P3R4-5a` .. `P3R4-5c` (as operations and as management) | RED on `4cab289` -> GREEN |
| **(e)** the GIT check **fails closed** on a truckless leg of an active load (the early return is gone) - a raise of the value of such a load is refused even when the truckless leg was forced in | `private.git_check_leg()` raises `GIT: the leg has no truck` when the leg has no truck and the load is not a draft | `P3R4-6a` .. `P3R4-6g` (the leg is forced onto the active load as postgres - the triggers are switched off for that one statement, the way a legacy row is written - and the raise is refused as operations and as management, the cancel with a raise is refused) | RED on `4cab289` -> GREEN |
| **(f)** a **cancel** that changes the value of the load is refused while any leg of it has no truck | `private.loads_guard()` refuses that cancel | `P3R4-6e` .. `P3R4-6g` | RED on `4cab289` -> GREEN |
| **a cancel is NEVER blocked** (the rule of the owner) | no rule of the migration touches a cancel without a change of the value | `P3R4-6h`, `P3R4-7a` .. `P3R4-7e` (an untouched draft, a draft with truckless legs, an active load without a change of the value) and the positive control `P3R4-8a` .. `P3R4-8c` (a normal delivery within the cover and its snapshot) | GREEN on `4cab289` -> GREEN (the controls) |

**The finding of this round:** the rule **(c)** was **already enforced** by the migration `101000` (the activation
refuses a leg without a vehicle), so `P3R4-4a` is **GREEN before the fix**. The assertion is kept - it is the rule of
the owner - and it is **not** counted as red. No test was weakened to make a count fit.

### Max's decision - every override that exists at the upgrade is VOIDED

**The root cause (Dennis, upgrade-backfill-m2):** the migration `101000` backfilled `granted_policy_*` from the
**CURRENT** policy of the truck of every grant that was already there and **not** from the policy at the **GRANT**
time, so a legacy blanket grant could carry a cover that was cut after the grant.

**The decision of the owner (Max):** every override that **EXISTS** when `101100` runs is **VOIDED** - it is not
deleted, it is marked:

- the two new columns `voided_at` and `voided_reason` are the **server's** (the migration writes them once; the
  guard of the grant refuses a client that sets or clears them - and a grant is never born voided);
- `private.git_override_covers()` **ignores the voided rows** - a voided override counts for nothing;
- the management grants a **new** override when one is still needed;
- on a **fresh install** the update of the migration touches **0 rows**.

**The choice of the migration (Tommy):** this is a **NEW** migration and the committed file `101000` is **NOT**
edited - the file that was reviewed stays exactly as it was reviewed and the upgrade path stays **LINEAR**: `101000`
backfills the granted policy of every override that is already there and `101100` voids those overrides. The
correction of the comment of `101000` (its lines 228-230 say that a grant of a leg **WITHOUT** a truck covers a truck
that is assigned later - the code does **NOT** do that since `100900`) is made in the header of `101100` and here.

**The tests:** `P3R4-U1` .. `P3R4-U5` in `tests/upgrade.sh` (the plan of the upgrade test is 24): the raise of a
legacy ACTIVE load with a truckless leg is refused, the PR1-era override is voided and **the row is still there**, the
raise that the PR1-era override used to allow is refused, a **fresh** grant after the upgrade is stored and the raise
passes with it. `P3R4-9a` .. `P3R4-9d` in `tests/24_pr3_review_r4.sql`: a client may neither set nor clear
`voided_at` and the guard refuses it as well.

### The should-fixes of the round 4

| Should-fix | What was done | Why |
|---|---|---|
| **S1** - the upgrade backfill of the granted policy (the owner decision of Max) | DONE - every override that exists at the upgrade is voided (the section above) | The decision of Max, the way the owner wanted it |
| **S2** - the grant-time transporter fallback is order-dependent (the first leg by seq, even with a NULL transporter) | DONE - the fallback takes the **first sibling leg with a NON-NULL transporter** (the first one by seq); a grant of a leg without a transporter may not name a truck of another transporter | The old fallback found nothing and the check of the transporter of the truck was skipped altogether |
| **S3** - a routine renewal of the truck voids a closed-leg grant | DOCUMENTED (as in the round 3) and CORRECTED in the round 7: the grant stops matching, so a CHANGE OF THE VALUE needs a fresh grant (it fails closed) - but a write that does not change the value (a notes edit, a plain cancel, a delivery) works and is no longer refused | A note only |
| **S4** - the comments and the documents | DONE - the four corrections are in the section below | The findings of Dennis |
| **S5/S6 (carried)** - Hermes reads the new customer VAT and address columns, the policy history, the real Storage | SKIPPED (as Tommy listed it): Hermes and the VAT/address columns are Herman's, the policy history comes with a later PR and the real Storage is checked after the merge | Out of PR3 |

### The corrections of the round 3 (the should-fix S4)

1. **`101000:228-230`** says that a grant of a leg **WITHOUT** a truck covers a truck that is assigned later - the
   code does **NOT** do that since `100900` (the grant of a truckless leg covers no truck at all). The committed file
   is **NOT** edited: the correction is in the **header of `101100`** and in this description.
2. **`tests/23_pr3_review_r3.sql:418`** called a **raise** a "cut" - the comment of `P3R3-2o` now says "the RAISE of
   the cover of V3 is stored".
3. **The S5 explanation of the round 3 was WRONG** (Dennis is right). The real reason of `planned=953` in
   `docs/test-run-pr3-r2-named-before.txt`: the run was captured from a **working tree** whose `tests/08_git.sql` still
   carried the **stale plan line** `-- plan: 60` while the file already held its **61 assertions** - the run printed
   **61 result lines** for that file (941 passed + 13 failed = 954 result lines, one MORE than the planned 953). The
   runner takes the plan from the **first line** of the file, so the total was under-counted by exactly one. The plan
   line was corrected to 61 **before** the tests-first commit `c82063c` (that commit changed the plan of
   `tests/08_git.sql` from 56 to 61), so the committed blob `bd3ab63` is consistent (61 planned = 61 produced) in
   `c82063c`, in `c9c3cc5` and at the head. The proof file is a historical record and it is left exactly as it was.
4. "Seven migrations of PR1 and PR2" -> **nine** (`20261121090000` .. `20261121090400` and `20261122090000` ..
   `20261122090300`).
5. **`P3R3-1j` was NOT red** before the round-3 fix - it was green (it is the control of `1f`/`1g`: a raise of the
   value alone is refused by the ordinary cover rule, with or without the fix). The round-3 table above is corrected.

### The migrations and the counts

- The migrations of PR3 are now **12**: `100000`, `100100`, `100200`, `100300`, `100400`, `100500`, `100600`, `100700`,
  `100800`, `100900`, `101000` and the new `101100` (`20261122101100_pr3_review_r4.sql`). The nine migrations of PR1
  and PR2 are untouched and **NO committed migration file was edited**.
- The new migration adds two columns to `public.git_overrides` (`voided_at`, `voided_reason`), voids every override
  that exists at the upgrade and replaces three functions: `private.legs_guard()` (the rules (a) and (d)),
  `private.loads_guard()` (the rules (b) and (f), the activation of (c)) and `private.git_check_leg()` (the fail-closed
  rule (e)); it replaces `private.git_overrides_granted_guard()` (the voiding is the server's and the fallback of S2)
  and `private.git_override_covers()` (the voided rows are ignored). Every function is SECURITY DEFINER with
  `set search_path = ''`, every relation is named with its schema and the privileges are stated explicitly - no
  application role (anon included) may execute a function of the private schema.
- The counts of the round 4: the tests-first commit `0945a3b` plans **1058** assertions (the suite of `4cab289` plans
  1009 and the round 4 adds 43 in `tests/24_pr3_review_r4.sql`, 5 in `tests/upgrade.sh` and 1 in
  `tests/20_pr3_review_r1.sql`).

### The proof (15r) of the round 4

**The proof (15r) of the round 4**, after the last code commit (`1557acc` - the description is a document, the code is
that commit):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
1557acc42a6a0f406baaa0a7005c6a4b60406ea8

SUMMARY: planned=1058 passed=1058 failed=0
RESULT: PASS
```

**Before the fix** (the tests of `0945a3b` on the code of `4cab289` - `docs/test-run-pr3-r4-before.txt`):

```
SUMMARY: planned=1058 passed=1026 failed=32
RESULT: FAIL
```

**After the fix** (the same tests on the code of the fix commit - `docs/test-run-pr3-r4-after.txt`):

```
SUMMARY: planned=1058 passed=1058 failed=0
RESULT: PASS
```

**The extra runs of the round 4** (two more full runs and one with the timezone of the runner forced to UTC - the dates
of the GIT rules are the dates of Johannesburg, so a run in UTC has to be green as well - the files are
`docs/test-run-pr3-r4-run2.txt`, `docs/test-run-pr3-r4-run3.txt` and `docs/test-run-pr3-r4-utc.txt`):

```
SUMMARY: planned=1058 passed=1058 failed=0
RESULT: PASS

SUMMARY: planned=1058 passed=1058 failed=0
RESULT: PASS

PGTZ=UTC bash scripts/test.sh:
SUMMARY: planned=1058 passed=1058 failed=0
RESULT: PASS
```

## Review round 5 (Dennis, head 2d087d6)

**Verdict of Dennis: FAIL on ONE must-fix (T2 - a truckless LEG can be closed on its own) and the should-fix S3 went to Max (the delivery of a load that was activated under an override that was later voided).**
Both are fixed here. The fix lives in ONE new migration -
`supabase/migrations/20261122101200_pr3_review_r5.sql` - and the tests live in ONE new file -
`tests/25_pr3_review_r5.sql` (plus the staged upgrade in `tests/upgrade.sh`).

### The must-fix T2 - a leg needs a truck and a cover to be delivered

**The root cause:** `private.legs_guard()` re-checks the GIT of an **open** leg **only** when its truck, its date or
its transporter changes (`101100:464-481`), so a **status-only** move of a leg to `delivered` ran **no** GIT check at
all. The lock of the delivered leg then wrote an **EMPTY** snapshot for a leg without a truck (`100400:253-277`) and
the fail-closed branch of `private.git_check_leg()` (`101100:324-333`) let a **draft** through anyway. A leg was
therefore closed with no truck, no cover and no snapshot (Dennis, p3r4b).

| Rule (the design of the owner: KISS) | The fix | The tests | Before -> after |
|---|---|---|---|
| **(a)** no leg may move into `delivered` while it has **no truck** - by every route: the direct UPDATE of the leg and the close of the load that cascades into its legs | `private.legs_delivered_lock()` raises `GIT: the leg has no truck` before it takes the snapshot | `P3R5-1a` .. `P3R5-1h` (the exact repro of Dennis as operations and as management), `P3R5-1i` .. `P3R5-1k` (the ML), `P3R5-1l` .. `P3R5-1n` (the truckless leg of an ACTIVE load), `P3R5-1o` .. `P3R5-1q` (the close of the load) | RED on `2d087d6` -> GREEN |
| **(b)** the delivery of a leg always takes the **server owned cover snapshot** and **FAILS CLOSED** when that snapshot would be EMPTY (the truck row is gone or its policy, its cover or its expiry is NULL) | `private.legs_delivered_lock()` refuses the delivery with `GIT: the delivery of the leg ... needs the cover of its truck` | `P3R5-1y`, `P3R5-1z` (the truck without a policy) and the control `P3R5-1r`, `P3R5-1s` (a covered leg still takes the cover of its truck) | RED on `2d087d6` -> GREEN |
| **(c)** a **cancel is NEVER blocked** - an untouched draft, a draft with truckless legs and an active load still cancel, and a leg that moves to `cancelled` keeps its empty snapshot (no goods moved) | no rule of the migration touches a cancel | `P3R5-1e` .. `P3R5-1g` (the cancel of the repro), `P3R5-1t` .. `P3R5-1x` (the three cancels), `P3R5-2r`, `P3R5-2s` (the cancel under a voided override) | GREEN on `2d087d6` -> GREEN (the controls) |

### Max's scope - a voided override counts for nothing at the delivery

**The root cause:** a close of a load or of a leg with an **unchanged** value does not re-run the GIT check, so a load
that was **activated** under an override that was later **voided** (`101100`) could still be **delivered** over its
cover (Dennis, S3, upgrade-from-r3-active).

**The fix:** the move of a leg to `delivered` - directly or through the close of its load, from a draft or from an
active load - runs the normal GIT check `private.git_check_leg(leg, load, the value of the load, the truck of the
leg, the date of the leg)`. A value above the cover is refused unless a **fresh, valid (not voided, bound)** override
covers it. A **cancel is not checked** and the edit of an **already delivered** leg keeps its own path and its own
rules (the guard returns before this check for a leg that is already closed).

| The case | The tests | Before -> after |
|---|---|---|
| an active load under an override that is then voided (the voiding is written as postgres, the triggers switched off - the simulation of the upgrade) may not be delivered, the load stays active | `P3R5-2d` .. `P3R5-2k` | RED on `2d087d6` -> GREEN |
| a **fresh** grant lets the delivery through and the snapshot is taken | `P3R5-2l` .. `P3R5-2n` | RED on `2d087d6` -> GREEN |
| a load over the cover with **no** override may not be delivered | `P3R5-2a` .. `P3R5-2c` | RED on `2d087d6` -> GREEN |
| the plain cancel of an active load under a voided override works | `P3R5-2o` .. `P3R5-2s` | GREEN on `2d087d6` -> GREEN (the control) |
| the **upgrade path**: the state of the round 3 (the nine migrations of PR1 and PR2 and the eleven migrations 100000-101000) with a round-3 named grant on an ACTIVE load over the cover, upgraded with `101100` and `101200` | `P3R5-U1` .. `P3R5-U8` in `tests/upgrade.sh` (the plan of the upgrade test is 32; a **second** scratch database is built and dropped by the script) | RED on `2d087d6` -> GREEN |

### The should-fixes of the round 5

| Should-fix | What was done | Why |
|---|---|---|
| **S1** - the comment of `tests/11:396-397` still said that a draft with no leg may be delivered | DONE - the comment now states that the leg count is checked on the way to `active` **and** on the way to `delivered` and that a load with no leg may **not** be delivered | the comment was stale since the review round 3 - **only** the comment changed, no assertion was touched |
| **S2** - `P3R1-3a2` counts the rows that its own legacy fixture wrote, so it proves nothing | DONE - the assertion is **kept** and **renamed** honestly: "the FIXTURE of the legacy close wrote the delivered legs (a fixture check, not a rule)" | no assertion was dropped and no assertion was weakened - the rule is covered by `P3R1-3a` and by `P3-06e` |
| **S3** - Max: should the delivery need a fresh grant after the voiding of the grant of the activation? | DONE - **yes**: the delivery of a leg runs the GIT check, so a voided override covers nothing at the delivery | the decision of Max, the way the owner wanted it |
| **S4** - note only: a truckless draft can be raised and then plain-cancelled in two statements | ACCEPTED, no change - no leg was closed and no goods moved; the fix of T2 covers the case where a leg IS closed | a note only |
| **Carried** - **S6** (the reads of Hermes, the history of the policy, the real Storage check after the merge) | CARRIED - unchanged | not in the scope of this round |

### The migrations and the counts of the round 5

The migrations of PR3 are now **13** (`100000` .. `101200`) - the new one is `20261122101200_pr3_review_r5.sql` and the
committed files (`101000`, `101100`) are **NOT** edited. The plan of the suite is **1111** (the tests of the round 5
added 45 assertions in `tests/25_pr3_review_r5.sql` and 8 checks in `tests/upgrade.sh`).

**Before the fix** (the tests of `5022002` on the code of `2d087d6` - `docs/test-run-pr3-r5-before.txt`):

```
SUMMARY: planned=1111 passed=1087 failed=24
RESULT: FAIL
```

**After the fix** (the same tests on the code of the fix commit - `docs/test-run-pr3-r5-after.txt`):

```
SUMMARY: planned=1111 passed=1111 failed=0
RESULT: PASS
```

**The proof of the last code commit** (`git rev-parse HEAD && bash scripts/test.sh | tail -3` on the fix commit
`53e950299f3097020ac7e57431d1c50d14a1a788` - the last code commit of this round; the commit of this description
changes no code and no test):

```
53e950299f3097020ac7e57431d1c50d14a1a788
SUMMARY: planned=1111 passed=1111 failed=0
RESULT: PASS
```

---

## Review round 6 (Dennis, comment 7082220347 - the round 5 FAILED on the must-fix T3)

The round 5 was failed on one point: the GIT cover of a **delivered** leg was checked on **one route only**.  The round 6
replaces the route-specific patching with **one final invariant**.

### The root cause (the must-fix T3)

`private.legs_delivered_lock()` ran the no-truck and the empty-snapshot checks **on a status change only** (`101200:99-124`);
a truck change on an already delivered leg only **re-took the snapshot** (`101200:125-135`); `legs_guard()` **returns early**
for a closed leg; and `private.git_override_covers()` (`101100:267-289`) matched a **NULL granted truck to a NULL truck** and
a **NULL granted policy to a truck whose policy is NULL** (`IS NOT DISTINCT FROM`) - so an override of a truckless leg became
the cover of a truckless leg.  Every round patched **one** route; Max ordered **one final invariant** instead.

### Design (Kimi plan, ordered by Max)

> Replace route-specific patching with one final database invariant covering every write route.  Add only
> `supabase/migrations/20261122101300_pr3_review_r6.sql`; earlier migrations remain unchanged.
>
> **Exact invariant** - for every leg whose final `status = 'delivered'`: (1) `vehicle_id` is non-NULL; (2) its server-owned
> snapshot has a nonblank policy number, a non-NULL finite nonnegative cover and a non-NULL expiry; (3) without an override,
> the snapshot expiry is on/after `delivery_date` and `loads.load_value_zar <= git_snapshot_cover_limit_zar`; (4) a non-voided
> override may instead approve the value/date, but only when it is bound to that leg, the current truck, the delivery date, the
> value and an unchanged granted policy through `git_override_covers`; (5) an override never supplies a missing cover - a NULL
> granted truck, policy number, cover or expiry never matches, and a NULL live policy field never matches through NULL = NULL.
>
> **Use the leg snapshot**, not the live policy of the truck, for the ordinary delivered-leg check: it is the cover under which
> the delivery happened and it keeps the historical edits after an expiry or a renewal.  A swap re-takes that snapshot from the
> new truck as today.  A matching override may approve a day beyond the expiry of the snapshot, but it may not repair a missing
> or invalid snapshot.  `git_check_leg` keeps its Johannesburg-current-date check for the assignment and the delivery; the final
> snapshot check compares the expiry with the **date of the delivery only**, never with Johannesburg today.
>
> **Trigger design** - a read-only checker and two trigger functions, all `SECURITY DEFINER`, `set search_path = ''`, with
> schema-qualified objects:
>
> ```sql
> private.git_assert_delivered_leg(p_leg_id uuid):
>   read the final leg and its load;  return unless leg.status = 'delivered';
>   no truck                  -> 'GIT: the leg has no truck';
>   missing/blank snapshot    -> 'GIT: the delivery of the leg % needs the cover of its truck';
>   invalid finite cover      -> 'GIT: invalid cover limit';
>   if strict git_override_covers(leg, truck, value, date) then return;
>   expiry before delivery    -> 'GIT: expires before delivery';
>   NULL load value           -> 'GIT: missing load value';
>   value above the snapshot  -> 'GIT: load value exceeds cover';
>
> CREATE CONSTRAINT TRIGGER legs_git_invariant
> AFTER INSERT OR UPDATE ON public.legs
> NOT DEFERRABLE FOR EACH ROW EXECUTE FUNCTION private.legs_git_invariant();   -- the NEW final row
>
> CREATE CONSTRAINT TRIGGER loads_git_invariant
> AFTER UPDATE ON public.loads
> NOT DEFERRABLE FOR EACH ROW EXECUTE FUNCTION private.loads_git_invariant();   -- every delivered leg of NEW.id, by id
> ```
>
> Non-deferrable constraint triggers run at the end of the statement, after the ordinary load-close cascade and the other
> triggers, so they judge the stored final rows whatever the route or the order of the triggers.  Every load UPDATE re-checks
> the delivered legs of that load - the value raises and the unrelated edits alike; the cancelled legs return immediately.
>
> `git_override_covers` is replaced only to fail closed on the NULL truck/policy bindings (the NULL-safe policy equality becomes
> an explicit non-NULL equality); every existing leg/date/value/policy binding and the voiding rules are retained.  The EXECUTE of
> every new or replaced function is revoked from `public`, `anon` and `authenticated`.
>
> **No trigger on `transporter_vehicles`** - `vehicles_guard` already checks the open legs and skips the closed ones.  The
> snapshot as the authority makes the renewals, the lower cover and the policy-number changes of a closed-leg truck safe; an old
> override stops matching after such a change, so a fresh grant is needed only when an override is really needed.
>
> **What stays** - `legs_delivered_lock` (a)/(b) (defence in depth, the ownership of the snapshot, the clear errors),
> `legs_guard` (the live-policy validation of Johannesburg and the locking), `delivered_leg_git_check`, `loads_delivered_lock`,
> the role/switch/reason/audit guards and the prohibition of an insert.  **Nothing is removed**: the final checks make some paths
> redundant, but they do not conflict.
>
> **Legacy fixtures** - `ALTER TABLE ... DISABLE TRIGGER USER` disables the user constraint triggers too, so the legacy fixtures
> that postgres builds still work and the new triggers do not validate the old rows retroactively during the migration.

### What was built

One new migration, `supabase/migrations/20261122101300_pr3_review_r6.sql` (no committed migration was edited - `101200` stays
exactly as it was reviewed):

| What | Where | What it does |
|---|---|---|
| the strict matcher | `private.git_override_covers` (replaced) | a NULL granted truck, a NULL granted policy number/cover/expiry or a NULL live policy field **never** matches; the voiding and the leg/date/value/policy bindings stay as they are |
| the checker | `private.git_assert_delivered_leg(uuid)` (new, read-only) | the one final check of one delivered leg - the truck, the snapshot, the expiry against the date of the delivery and the value of the load against the cover of the snapshot |
| the trigger of the legs | `private.legs_git_invariant()` + `CREATE CONSTRAINT TRIGGER legs_git_invariant` | `AFTER INSERT OR UPDATE` on `public.legs`, `NOT DEFERRABLE`, `FOR EACH ROW` - the final row |
| the trigger of the loads | `private.loads_git_invariant()` + `CREATE CONSTRAINT TRIGGER loads_git_invariant` | `AFTER UPDATE` on `public.loads`, `NOT DEFERRABLE`, `FOR EACH ROW` - every delivered leg of that load, ordered by id |
| the privileges | the four functions | `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names, `REVOKE EXECUTE ... FROM public, anon, authenticated` |

The cancelled legs are exempt (a plain cancel - a cancel that does not CHANGE the value - always works; a cancel that
changes the value is judged like any other change of the value, the rule of the round 7) and **no existing check was
removed** (defence in depth).

### The tests of the round 6

`tests/26_pr3_review_r6.sql` (new, plan 66 in the round 6 and plan 90 after the round 6b, the names `P3R6-*`):

| The group | What it proves |
|---|---|
| `P3R6-1` | the exact sequence of Dennis (p3r5b, T3a): the grant with a NULL truck, the clear of the truck of the delivered leg, the raise over the cover and the plain cancel - with the control of the clear without a grant |
| `P3R6-2`, `P3R6-3` | p3r5c (T3b, draft parent) and p3r5e (T3b, delivered parent) with the p3r5d control |
| `P3R6-4` | the raise of the value of a load whose leg is **already delivered**: refused above the cover of the snapshot, allowed by a **matching** override, refused by a voided one and by one that is mismatched by the day, the truck, the amount, the leg or a stale policy |
| `P3R6-5` | the **routes**: the direct UPDATE of the leg, the close of the load and the INSERT of a delivered leg - where an older BEFORE guard refuses already, **only that named BEFORE trigger** is disabled in the fixture (as postgres, inside the transaction), so the constraint trigger itself has to fire |
| `P3R6-6` | what still works: a covered delivery, the Management swap of a delivered leg onto a covered truck (with the switch and the reason), the plain cancels of a draft, a truckless draft and an active load, the empty snapshot of a cancelled truckless leg and the renewal of the policy of a closed-leg truck |
| `P3R6-7` | the **catalog**: the two constraint triggers exist, are `NOT DEFERRABLE` and sit on the tables of the application, the four functions are `SECURITY DEFINER` with `search_path = ''` and no EXECUTE for `anon`, `authenticated` or `PUBLIC` |

### The older tests that were changed (the reason of every one of them)

The two assertions below encoded the **hole** of the round 5 (an override with no truck and no policy replacing a missing
cover).  They now state the new rule, and **no assertion was weakened** - every changed test keeps a **positive control on a
covered leg**:

| The test | What it said | What it says now | The control |
|---|---|---|---|
| `tests/20_pr3_review_r1.sql` `P3R1-3e` (+ the new `P3R1-3e2`) | "the same raise passes with the override of the leg" - the override of the truckless leg `...821` was the cover of the truckless leg | "the raise with an override that has **NO truck** is refused (an override without a truck never matches)" and "the value of the load of item 3 is still 400000.00 after the refused raise" | the new `P3R1-3f`: a raise above the cover of the **covered** leg `...822` passes with a **matching** override |
| `tests/21_pr3_cancelled_lock.sql` `P3R1-X15b` | "the override of that leg lets the raise of a cancelled load through" | "an override that has **NO truck** never matches - the raise of a cancelled load is refused" and the value stays 1000.00 | the new `P3R1-X15c`: a raise of a cancelled load with a **covered** leg passes with a matching override |
| `tests/upgrade.sh` `P3R5-U2` (the result 26) | the refusal of the delivery of the active load over the cover had to be a nonzero status only | the refusal has to be a nonzero status **and** the message of the server `GIT: load value exceeds cover` (the should-fix **S1** of the round 5) | the plan of the upgrade test stays 32 |

### The should-fixes of the round 6

| Should-fix | What was done | Why |
|---|---|---|
| **S1 / U2** - the refusal of `tests/upgrade.sh` had to carry the text `GIT: load value exceeds cover` | DONE - the result 26 requires the nonzero status **and** the message of the server | the should-fix of the round 5, closed in this round |
| **S2** - a cancelled truckless leg blocks the activation/delivery of its draft | **PARKED** (Max and Herman) - no change | a separate workflow policy; changing it here would silently broaden the round 6 |
| **S6** (the reads of Hermes, the history of the policy, the real Storage check after the merge) | **CARRIED** - unchanged | not in the scope of this round |

### The deviations from the plan

| The point of the plan | What was done | Why |
|---|---|---|
| the race test `P3R6-C1` (a load-value edit against a delivered-leg edit/close) in `tests/concurrency.sh` | **SKIPPED** - it was not added | the harness of that file counts a fixed plan of 10 and a race there would make the suite flaky; the risk of the design is answered by the two `NOT DEFERRABLE` constraint triggers (they run at the end of the statement, on the stored final rows) - the race is reported here instead of being faked |
| the checker compares the expiry with the date of the delivery | as the plan says | the check never uses the current date of Johannesburg |

### The migrations and the counts of the round 6

The migrations of PR3 are now **14** (`100000` .. `101300`) - the new one is `20261122101300_pr3_review_r6.sql` and the
committed files (`101000`, `101100`, `101200`) are **NOT** edited.  The plan of the suite is **1180** (the tests of the round 6
added 66 assertions in `tests/26_pr3_review_r6.sql`, 3 assertions in the two older files and the stronger check in
`tests/upgrade.sh`).  The **round 6b** (the owner check of Tommy, below) adds one migration and 24 assertions: the migrations
of PR3 are now **15** (`100000` .. `101400`) and the plan of the suite is **1204**.

**Before the fix** (the tests of `70323ba` on the code of `9001b33` - `docs/test-run-pr3-r6-before.txt`):

```
SUMMARY: planned=1180 passed=1149 failed=31
RESULT: FAIL
```

**After the fix** (the same tests on the code of the fix commit - `docs/test-run-pr3-r6-after.txt`):

```
SUMMARY: planned=1180 passed=1180 failed=0
RESULT: PASS
```

**The proof of the last code commit** (`git rev-parse HEAD && bash scripts/test.sh | tail -3` on the fix commit
`1980c9a68cb3a722b0a40a08fea21098517d1c64` - the last code commit of the branch, the fix of the round 6b; the commit of this
description changes no code and no test):

```
1980c9a68cb3a722b0a40a08fea21098517d1c64
SUMMARY: planned=1204 passed=1204 failed=0
RESULT: PASS
```

### Round 6b - the owner check of Tommy (the DELIVERED legs of a CANCELLED load)

**The owner check of the round 6 found ONE gap in the invariant.**  The round 6 is right - one final check, whatever the
route - but the final check had a hole: it never judged the delivered legs of a **cancelled** load.

#### The root cause

`private.loads_git_invariant()` (the AFTER CONSTRAINT trigger of the loads of the round 6, `101300:271-298`) began with
this early return:

```sql
if new.status = 'cancelled' then
  return null;
end if;
```

The REASON of the early return was right - a cancel is never blocked - but its SCOPE was too wide.  A cancelled load may
still hold a **delivered** leg: the cancel of a load only moves its **open** legs to `cancelled` (`100500:83-104` - a leg
that was delivered before the cancel stays delivered with its snapshot).  The load whose leg 1 was delivered before the
cancel therefore keeps a delivered leg with a server owned cover snapshot, and the early return took the invariant out of
the game for every load UPDATE of that load:

- the **Management edit of a cancelled load that raises its value** - the load goes over the cover of the snapshot of its
  delivered leg, and
- a **cancel and a raise in ONE statement** - the load is cancelled AND its value is raised above that cover in the same
  UPDATE.

The older BEFORE guards refuse those writes today (the lock of the closed load, `private.loads_delivered_lock()`, and the
M1 re-check of the guard of the load, `private.loads_guard()`), but the invariant is meant to be the **ONE final check
whatever the route** (Max).  Max's rule exempts a **cancelled leg**, not a cancelled load.

#### The fix

One new migration, `supabase/migrations/20261122101400_pr3_review_r6b.sql` (**no committed migration is edited**):
`private.loads_git_invariant()` is replaced **without** the early return - it judges **every delivered leg of the load,
whatever the status of the load is**.  Nothing else changes:

| What | Where | What it does |
|---|---|---|
| the trigger of the loads | `private.loads_git_invariant()` (replaced) | the same loop over the delivered legs of the load - **the early return of `101300:282-284` is GONE** |
| the checker | `private.git_assert_delivered_leg()` | unchanged - it already skips every leg that is not `delivered`, so a **cancelled leg stays exempt** |
| the strict matcher | `private.git_override_covers()` | unchanged - a matching override may still approve the value and the day of a delivered leg of a cancelled load |
| the trigger of the legs | `private.legs_git_invariant()` | unchanged - the trigger `loads_git_invariant` itself needs no change (the function it calls is the one that is replaced) |
| the privileges | the replaced function | `SECURITY DEFINER`, `set search_path = ''`, schema-qualified names, `REVOKE EXECUTE ... FROM public, anon, authenticated` |

A plain cancel still works: the value of a cancelled load is within the cover of the snapshot of its delivered leg (that
is the state the delivery checked) and the legs that the cancel closes are `cancelled` - exempt.

#### The tests of the round 6b

`tests/26_pr3_review_r6.sql` grows from **66** to **90** assertions (the names `P3R6-8*`):

| The test | What it proves |
|---|---|
| `P3R6-8a` .. `P3R6-8f` | the fixture: an ML (draft, value 100 000) with leg 1 on the covered truck T1 (cover 500 000) delivered and leg 2 open - the **plain cancel works**, the delivered leg stays delivered with its snapshot and the open leg becomes `cancelled` |
| `P3R6-8g`, `P3R6-8h` | the raise of the **cancelled** load to 9 000 000 is **refused by the constraint trigger** with the message `GIT: load value exceeds cover` and the value stays 100 000 - with **only** the older BEFORE trigger `loads_trg_delivered_lock` (the lock of the closed load) disabled |
| `P3R6-8i` .. `P3R6-8k` | the control: the **same raise with a MATCHING override** (the leg, the NAMED covered truck, the value and the day) passes and the value is 9 000 000 |
| `P3R6-8l` .. `P3R6-8n` | the **cancel and the raise to 9 000 000 in ONE statement** on a fresh ML is refused with the same message and the load is still a draft with its old value - with **only** the older BEFORE trigger `loads_trg_guard` (the M1 re-check of the guard of the load) disabled |
| `P3R6-8o` .. `P3R6-8x` | what still works: the plain cancel of an ML with a covered delivered leg, of a draft ML with no delivered leg and of an ACTIVE ML with no delivered leg |

The two older BEFORE triggers are switched off **by name** (as postgres, inside the transaction - the `P3R6-5` pattern),
never with `disable trigger user`, so that the AFTER CONSTRAINT trigger of the round 6 is the only thing that stands
between the write and the bad row.  No other trigger of `public.loads` refuses those two writes
(`loads_trg_guard`, `loads_trg_loadcon`, `loads_trg_no_delete`, `loads_trg_hermes`, `loads_trg_edit_reason_reset` and
`loads_trg_close_legs` stay on).

#### The migrations and the counts of the round 6b

- The migrations of PR3 are now **15**: `100000`, `100100`, `100200`, `100300`, `100400`, `100500`, `100600`, `100700`,
  `100800`, `100900`, `101000`, `101100`, `101200`, `101300` and the new `101400`
  (`20261122101400_pr3_review_r6b.sql`).  The nine migrations of PR1 and PR2 are untouched and **NO committed migration
  file was edited** - the files that were reviewed (`101000`, `101100`, `101200`, `101300`) stay exactly as they were
  reviewed.
- The new migration replaces **ONE** function (`private.loads_git_invariant()`); it is `SECURITY DEFINER` with
  `set search_path = ''`, every relation is named with its schema and its privileges are stated explicitly - no
  application role (anon included) may execute it.
- The counts of the round 6b: the plan of the suite is **1204** (the suite of the round 6 planned 1180 and the round 6b
  adds **24** assertions in `tests/26_pr3_review_r6.sql`).  No other test file and no older assertion was changed.

**Before the fix** (the tests of `26bd4b9` on the code of `daab378` - `docs/test-run-pr3-r6b-before.txt`):

```
SUMMARY: planned=1204 passed=1200 failed=4
RESULT: FAIL
```

The four red assertions are `P3R6-8g`, `P3R6-8h`, `P3R6-8m` and `P3R6-8n` - the refusal of the raise of the cancelled
load, the value that stayed 100 000, the refusal of the cancel and the raise in one statement and the load that stayed a
draft.

**After the fix** (the same tests on the code of the fix commit `1980c9a` - `docs/test-run-pr3-r6b-after.txt`):

```
SUMMARY: planned=1204 passed=1204 failed=0
RESULT: PASS
```

#### The proof (15r) of the round 6b

**The proof (15r) of the round 6b**, after the last code commit (`1980c9a` - the description is a document, the code is
that commit):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
1980c9a68cb3a722b0a40a08fea21098517d1c64

SUMMARY: planned=1204 passed=1204 failed=0
RESULT: PASS
```

The upgrade path of `tests/upgrade.sh` (32 assertions) is green in both runs: the legacy load that was cancelled before
PR3 has no delivered leg (its open legs are closed as `cancelled` by the backfill of `100500`) and the plain cancel of the
second load over the cover has no delivered leg either - a cancelled LEG is exempt, exactly as before.

## Review round 7 (Dennis, the review at head `97bfe9a` - the verdict was FAIL with two must-fixes)

**The head that was reviewed:** `97bfe9a137ae5c94ceda519239314dd6065a331f` (the description of the round 6b).  The two
must-fixes (M1 and M2), the should-fix S1 and the decision of Max about the CANCELLED legs are fixed here.  The
migrations of PR3 are now **16** (`20261122100000` .. `20261122101500`) and the file of the round 7 is NEW - no committed
migration was edited.

### M1 - the invariant locked the load after a renewal and on the legacy rows

**The root cause.**  `private.loads_git_invariant()` (`101400:86-106`) re-judges EVERY delivered leg of the load on
EVERY UPDATE of the load - even when neither the value nor the status changes - and `private.git_override_covers()`
(`101300:103-147`) compares a grant with the **LIVE** policy of the truck.  A routine renewal therefore stops the grant
from matching, the delivered leg of the load is no longer covered and EVERY later write of the load (a notes edit, a
plain cancel, a delivery) was refused with `GIT: load value exceeds cover`.  The same happened on the LEGACY rows: a
main-era delivered leg without a truck (`GIT: the leg has no truck`) and a legacy leg whose snapshot expires before its
delivery day.

**The fix (the reading of the owner).**  The loop of the load runs **only when the value of the cargo changes**
(`new.load_value_zar is distinct from old.load_value_zar`), whatever the status of the load is.  The rule is stated in
the header of the migration and it is the reading of the owner of "only when the value or the status changes, never on a
plain cancel":

* a **status change with an unchanged value judges nothing new** - the stored delivered legs and the value of the load
  are the same, and every leg that MOVES to delivered is still judged by the legs constraint trigger
  (`private.legs_git_invariant()`) and by the legs guard.  Judging it again is exactly what blocked the delivery after a
  renewal;
* the loop still runs on a **value raise**, on a **cancel with a change of the value**, on a **value raise of a
  cancelled load that holds a delivered leg** (the intent of the round 6b) and on a delivery or an activation that
  changes the value;
* the loop does NOT run on a **plain cancel** (the value is unchanged), on a **notes-only edit** and on a status change
  with the value unchanged.

**The open question for Max.**  The grant still matches the **LIVE** policy of the truck, so a **value change after a
renewal still needs a fresh grant** (the rule fails closed).  Whether a grant of an ALREADY DELIVERED leg has to match
the **snapshot** policy of the leg ('the snapshot is the authority') is NOT decided by this round - it is left open for
Max.

### M2 - a grant bound to a blank policy still matched

**The root cause.**  `private.git_override_covers()` (`101300:134-145`) checks the granted and the live policy number
against NULL only - a policy number of spaces is not NULL - and the grant copies the live policy as it is
(`101100:198-207`).  A grant that named a BLANK policy therefore matched a truck whose policy number was blank and the
value of the load could be raised over the cover.

**The fix (three parts).**

1. a policy number that holds **no visible character** is stored as **MISSING**: a NEW BEFORE INSERT OR UPDATE trigger
   (`private.vehicles_policy_normalise()`) normalises it with the house test `private.visible_text()` (the whitespace of
   every kind, the tab, the newline, the no-break space U+00A0, the zero width characters U+200B, U+200C, U+200D,
   U+2060, U+FEFF).  The existing rows are normalised by the migration itself - the guard of the vehicle (the trigger
   `transporter_vehicles_trg_guard`) would refuse a truck whose policy loses its cover, so **only that one trigger** is
   switched off for that one statement and it is switched on again right after it;
2. the matcher requires **both** the granted and the live policy number to hold a real letter or a digit
   (`~ '[[:alnum:]]'`);
3. the **S1** of the same replacement: a grant with a **NULL delivery date matches NOTHING** (the `IS NOT DISTINCT FROM`
   of the round 3 is gone - `o.granted_delivery_date is not null and o.granted_delivery_date = p_delivery_date`).

### Max's decision (the round 6, Q4) - a CANCELLED leg carries no goods

`private.loads_guard()` (replaced in the migration of the round 7, the body of `101100:497-645` copied as it is) counts
**only the legs that are not cancelled** in the leg count (an LC needs exactly 1 leg, an ML at least 2), in the
activation loop (every leg needs a transporter, a truck and a day), in the 'a load needs at least 1 leg' check and in the
'no truckless leg at delivery' check.  Everything else of the guard stays exactly as it was.

### The upgrade audit (Dennis)

The migration raises a **NOTICE** with the count (and the first 50 leg ids) of the delivered legs that ALREADY break the
invariant - a leg without a truck, a leg with an empty snapshot, a leg whose load has no value and a leg whose value is
above the cover of its snapshot without a matching override.  **No row is changed by the audit.**  The NOTICE of a fresh
database is `PR3 round 7: no delivered leg breaks the GIT invariant`.

### The tests of the round 7

`tests/27_pr3_review_r7.sql` (NEW, plan 64, the names `P3R7-*`) and the four new checks of the upgrade path
(`P3R7-U*` in `tests/upgrade.sh`, the plan of that file is now 36).

**Before the fix** (`docs/test-run-pr3-r7-before.txt`, the commit `7370445`, the migration of the round 7 does NOT
exist in that run):

```
SUMMARY: planned=1268 passed=1240 failed=28
RESULT: FAIL
```

The 28 red assertions are exactly the ones that the round 7 changes:

```
P3R7-1g, P3R7-1h   the notes edit of the load after the renewal
P3R7-1i, P3R7-1j   the plain cancel of the load after the renewal
P3R7-1o, P3R7-1p   the delivery of the load with an unchanged value after the renewal
P3R7-2a, P3R7-2b   the plain cancel of a legacy load with a delivered truckless leg (operations)
P3R7-2c, P3R7-2d   the plain cancel of a legacy load with a delivered truckless leg (management)
P3R7-2e, P3R7-2f   the notes edit of a legacy load with a delivered truckless leg
P3R7-3c           the blank policy number of a truck is stored as MISSING
P3R7-3e, P3R7-3f   the raise under a grant that names a blank policy is refused
P3R7-3h, P3R7-3j, P3R7-3l, P3R7-3n   the tab, the newline, the no-break space and the zero width space are stored as MISSING
P3R7-4c, P3R7-4d   the raise under a grant with a NULL day is refused
P3R7-5a .. P3R7-5d the ML with a cancelled truckless leg activates and delivers
P3R7-5f .. P3R7-5h the LC with a cancelled truckless leg activates and delivers
```

No other assertion of the suite was red and no assertion that had to be red was green.  The four new checks of the
upgrade path are red on the code of the round 6 as well (the plain cancel and the notes edit of the main-era load with
a delivered truckless leg and the blank policy number of a main-era truck).

**THE CORRECTION OF THE ROUND 8 (Dennis, S6):** the four checks `P3R7-U*` were **NOT** test-first.  They landed in the
commit `d48838f` - AFTER the fix of the round 7 (`487e2b1`) - and they are therefore NOT in the before-log of the round 7
(`7370445`).  They are meaningful (three of them fail without the migration of the round 7 and the fourth is the
control), but they must not be described as test-first.  The checks of the round 8 (`P3R8-U*`) ARE test-first: they are
in the tests-first commit and in the before-log of the round 8.

**After the fix** (`docs/test-run-pr3-r7-after.txt`, the commit `d48838f`):

```
SUMMARY: planned=1272 passed=1272 failed=0
RESULT: PASS
```

### The older tests that changed

**No older assertion was changed and no assertion was weakened.**  The only change to an older test file is the ADDITION
of the four checks `P3R7-U*` to `tests/upgrade.sh` (the plan of that file went from 32 to 36) - the reason is the round 7
itself: the upgrade path had to prove that a main-era load with a delivered truckless leg can be cancelled and noted
after the upgrade and that the blank policy number of a main-era truck is stored as MISSING.  The checks of the rounds 1
to 6 (including the `P3R6-8*` of the round 6b - the value raise of a cancelled load with a delivered leg is refused and
the cancel with a raise is refused) are unchanged and green.

### The race script (the should-fix of the round 6)

`tests/race_r7.sh` is NEW and it is **outside the fixed plan harness** - `scripts/test.sh` does NOT run it.  It runs the
two races of the round 7 with a FORCED interleaving of two psql sessions (the first session holds the row lock of the
load with `pg_sleep`, the second one writes in the meantime and waits for that lock) and it asserts that the final state
is always consistent - a delivered leg is never left uncovered.  The header of the script and the README (the section
'Running the tests') say how to run it (`bash scripts/test.sh` first - it needs the database `tms_test` - and then
`bash tests/race_r7.sh`).

**The results of the three runs** (the raise of the value vs the delivery of the leg and vs the swap of a closed leg):

```
run 1: SUMMARY: planned=7 passed=7 failed=0
run 2: SUMMARY: planned=7 passed=7 failed=0
run 3: SUMMARY: planned=7 passed=7 failed=0
```

Every run: no delivered leg was left uncovered, the raise over the cover never changed the value of the load and the swap
of a closed leg to a truck without a policy was refused.

### The should-fixes of the round 7

| Should-fix | What was done | Why |
|---|---|---|
| **S1** - a grant with a NULL day matches a leg with a NULL day | DONE - a grant with no day matches nothing (`101500`) | the matcher compared the day with `IS NOT DISTINCT FROM` |
| **S2** - the lines of the description about a plain cancel and about a renewal | DONE - the two lines are corrected above (and the S3 of the round 3 with them) | the round 7 changed the rule |
| **the race script** | DONE - `tests/race_r7.sh`, three green runs, documented in the README | the script of the round 6 |
| **S6 (carried)** - the Hermes VAT/address reads, the policy history, the real Storage | SKIPPED (as Tommy listed it) | out of PR3 |
| **open for Max** - the grant of an already delivered leg against the SNAPSHOT policy | OPEN - not decided by this round | Max |

### The proof (15r) of the round 7

The proof (15r) is after the last code commit (`487e2b1` - the description is a document, the code is that commit; the
commit `d48838f` only adds the checks of the upgrade path, the race script and the README):

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3
d48838f2277f988795bd49dd5ed60e59dd24f1b5

SUMMARY: planned=1272 passed=1272 failed=0
RESULT: PASS
```

## Review round 8 (Dennis, comment 7084191178 - the round 7 FAILED on R7-M1 and R7-M2)

**Head reviewed:** `8423588` (the description of the round 7).  This round is the answer to that review: the two
must-fixes of the round 7 are fixed, and the scope was cut by Max.

### The scope of Max (what is in this round and what is not)

| Item | In this round? | Why |
|---|---|---|
| **R7-M1** - a Hangul filler policy number counts as a real policy | **YES - fixed** | a must-fix of the review |
| **R7-M2** - an active ML can cancel legs below the minimum and still deliver | **YES - fixed** | a must-fix of the review |
| **S4** - the race script does not test what it claims | **YES - rewritten** (its own commit, after the fix) | a should-fix that was asked for |
| **S1** - the upgrade audit misses part of the invariant + the legacy expired-snapshot test | **NO - next PR** | Max cut it out of this round |
| **S2** - the value loop still judges cancelled legs | **NO - open for Max** | it fails closed |
| **S3** - the activation re-judges delivered legs against the live policy | **NO - open for Max** | it fails closed, it goes with Q6 |
| **S5** - the `NAMES` array of `tests/upgrade.sh` has literal commas | **NO - cosmetic** | Max cut it out |
| **Q6** - the live policy or the snapshot policy of a delivered leg | **NO - open for Max** | **the LIVE policy matching STAYS** |
| **the owner note P11** - a legacy truckless delivered load can never change value | **NO - a note** | it fails closed and no grant can repair it |

### R7-M1 - the root cause

A policy number was tested with `~ '[[:alnum:]]'`, and `[[:alnum:]]` matches **every letter of the collation of the
database**.  U+3164, U+FFA0, U+115F and U+1160 are neither whitespace nor invisible: they survive
`private.visible_text()` (the test of the blank of the round 7) and they count as letters.  Every place that tested a
policy number accepted them:

* `private.vehicles_policy_normalise()` (101500:218-220) - the normaliser nulls a policy only when it is EMPTY;
* `private.git_check_leg()` (101100:351-357) - the assignment;
* `private.git_assert_delivered_leg()` (101300:212-216) - the snapshot of a delivered leg;
* `private.git_override_covers()` (101500:175-192) - **both** sides of the matcher;
* `private.git_check_leg_cover()` (100700) - the snapshot of a delivered leg (the edit of a closed leg);
* `private.delivered_leg_git_check()` (100700) - the live policy of the new truck of a swap.

So a leg delivered on a truck whose policy number renders as blank, and a grant on that policy lifted the load above the
cover.

**THE FINDING OF THIS ROUND (it is worth more than the fix):** the rule was the rule of the **locale**.  On a database
whose collation is `en_US` (the locale of a Supabase project) the Hangul fillers ARE letters and the hole is open; on
a `C` database they are not and the hole is invisible.  A rule that changes with the collation of the server is not a
rule - the same code is safe on one server and unsafe on another.

### R7-M1 - the fix (ONE predicate)

`private.policy_is_real(p_text text) returns boolean` - **immutable**, `SECURITY DEFINER`, `set search_path = ''`:

```sql
select p_text is not null
   and p_text ~ '[A-Za-z0-9]'
```

A policy number is real when it holds an **ASCII** letter or an **ASCII** digit - no locale is involved.  The predicate is
used in **every** place that used `[[:alnum:]]`:

| place | the change |
|---|---|
| `private.vehicles_policy_normalise()` | a policy number that is not real is stored as **MISSING** (NULL), on the INSERT and on the UPDATE |
| `private.git_check_leg()` | the assignment **fails closed** on it (`GIT: missing policy`) |
| `private.git_assert_delivered_leg()` | the snapshot **fails closed** on it |
| `private.git_override_covers()` | **both** sides of the matcher: a grant that names a policy that is not real matches **nothing** |
| `private.git_check_leg_cover()` | the snapshot of a delivered leg fails closed on it |
| `private.delivered_leg_git_check()` | the live policy of the new truck fails closed on it |

**The live policy matching STAYS** (the decision of the owner: a grant is bound to the truck and to the policy of that
truck of the day) and the rule of the round 7 about the **day** of the grant stays as it is (a grant with no day
matches nothing).

**The existing rows are cleaned with the same predicate** - a truck whose policy number is not real is stored with no
policy number.  Exactly as the round 7 did it, the guard of the vehicle (`transporter_vehicles_trg_guard`) is switched
off for that ONE statement and switched on again right after it.  **The snapshots of the delivered legs are NOT
rewritten**: they are the server owned history of a delivery, and the checker refuses a later change of the value on
them (the rule of the round 6).

**The grant-time copy needs no change** - and this is why: the copy takes the policy of the truck, and the normaliser
has already stored that policy as NULL when it is not real, so a grant can never carry a policy number that is not real.
A grant of the old rows that carries such a policy (a grant of before the upgrade) can never match any more, because
the matcher now tests both sides with the predicate.

### R7-M2 - the root cause and the fix

`private.loads_guard()` (101500:310-329) ran the count of the legs (an LC needs exactly 1 leg, an ML at least 2) **only**
on the activation and on `draft -> delivered`.  An active ML could therefore cancel its legs until one was left and
then deliver.  The fix is **one condition**: the count runs on **every** move to `delivered` -

```sql
if (new.status = 'active' and old.status is distinct from 'active')
   or (new.status = 'delivered' and old.status is distinct from 'delivered') then
```

Everything else of `private.loads_guard()` stays exactly as it was (the loadcon, the kind, the server stamps, the
activation loop, the "at least 1 leg" and the "no truckless leg at delivery" checks, the cancel with a change of the
value and the re-check of the value).  A cancelled leg carries no goods (the decision of Max of the round 6) and is not
counted here either.

### The tests of the round 8

`tests/28_pr3_review_r8.sql` (NEW, plan 44, the names `P3R8-*`) and **one** new check of the upgrade path
(`P3R8-U*` in `tests/upgrade.sh`, the plan of that file went from 36 to 37).

The `P3R8-*` names cover: the four Hangul fillers on the INSERT and on the UPDATE (stored as MISSING), the assignment on
a filler policy (refused with `GIT: missing policy`), the grant on a legacy delivered leg whose snapshot holds a filler
(the raise is refused and the grant names no policy), the positive controls (`POL-7`, ` POL-7 ` and `POL<NBSP>1` are
stored as they were written, and a grant with a real policy still lifts the value), and the four sequences of R7-M2 (the
ML with 2 legs, the ML with 3 legs, the ML with 3 legs as the control and the LC as the control).

**The test order is strict in this round (Dennis, S6): every new or changed test is in the tests-first commit, and that
commit is pushed BEFORE the fix commit.**  The fix commit changes **nothing** under `tests/`.

### Before and after

**Before the fix** (`docs/test-run-pr3-r8-before.txt`, the tests-first commit, the migration of the round 8 does NOT
exist in that run):

```
SUMMARY: planned=1317 passed=1298 failed=19
RESULT: FAIL
```

The 19 red assertions are exactly the ones that the round 8 changes:

```
P3R8-1a .. P3R8-1d   the four Hangul fillers are stored as MISSING (the INSERT)
P3R8-1f, P3R8-1h, P3R8-1j, P3R8-1l   the four Hangul fillers are stored as MISSING (the UPDATE)
P3R8-2a   the assignment of a leg on a filler policy is refused with 'GIT: missing policy'
P3R8-2b   the leg on the filler truck is NOT stored
P3R8-2c   the load L1 holds no leg at all
P3R8-3b   the grant names NO policy number
P3R8-3c   the raise of L2 under the grant is refused with a GIT message
P3R8-3d   the load L2 keeps its value of 400 000
P3R8-5c, P3R8-5d   the delivery of the ML L4 with 1 leg is refused and L4 stays active
P3R8-5h, P3R8-5i   the delivery of the ML L5 with 1 leg is refused and L5 stays active
P3R8-U    the filler policy number of a main-era truck is stored as missing after the upgrade
```

**No other assertion of the suite was red and no assertion that had to be red was green.**

**After the fix** (`docs/test-run-pr3-r8-after.txt`):

```
SUMMARY: planned=1317 passed=1317 failed=0
RESULT: PASS
```

### The older tests that changed

**No older assertion was changed and no assertion was weakened.**  The only change to an older test file is the ADDITION
of **one** check, `P3R8-U*`, to `tests/upgrade.sh` (the plan of that file went from 36 to 37) - the reason is the round 8
itself: the upgrade path has to prove that a main-era truck whose policy number is a Hangul filler is stored with no
policy number after the upgrade.  The checks of the rounds 1 to 7 (including the `P3R7-U*` of the round 7) are unchanged
and green.

**And the correction of the round 7 (Dennis, S6):** the four checks `P3R7-U*` of the round 7 were **NOT** test-first -
they landed in the commit `d48838f`, AFTER the fix of the round 7 (`487e2b1`).  They are meaningful (three of them fail
without the migration of the round 7 and the fourth is the control), but they must not be called test-first.  The checks
of THIS round (`P3R8-U*`) are test-first.

### The race script (the should-fix S4)

`tests/race_r7.sh` is **outside the fixed plan harness** - `scripts/test.sh` does NOT run it - and it is rewritten in its
OWN commit, AFTER the fix commit.  **It is not a test-first test and it is not called one.**  The rewrite does what
Dennis asked for: the "raise" sessions really raise `load_value_zar` above the cover, every session runs as an APP role
(`set role authenticated` with the claims of the seeded operations/management users), the fixtures are FRESH on every
run (new uuids), the outcome of every session is captured (the exit status AND the server error text) and checked
against the expected result (the loser refused with the expected `GIT: ...` text, the winner OK) together with the
final state, no error is hidden, and the cleanup is LOUD (it prints the leftover ids when it cannot remove the rows).

### The results of the three runs of the race script

```
run 1: SUMMARY: planned=27 passed=27 failed=0
run 2: SUMMARY: planned=27 passed=27 failed=0
run 3: SUMMARY: planned=27 passed=27 failed=0
```

Every run: the raise of the value was refused with a `GIT: ...` message of the server, the other session of the race
succeeded, the value of the load never moved above the cover, no delivered leg of the run was left uncovered, and the
cleanup removed every row of the run (the rows of the run are printed when it cannot).

### The migrations of the round 8

`supabase/migrations/20261122101600_pr3_review_r8.sql` is **NEW** - the committed migrations (101000 to 101500) are not
edited, and no migration of the round 7 was touched.  The PR3 migrations are now **17** (100000 to 101600) and the
schema as a whole is 26 files (the nine of PR1/PR2 and the seventeen of PR3).

Every function of the migration is `SECURITY DEFINER` with `set search_path = ''`, every relation is named with its
schema, and the `EXECUTE` of every function of the private schema is revoked from `public`, `anon` and `authenticated`.

### The proof (15r) of the round 8

The proof (15r) is after the last code commit:

```
$ git rev-parse HEAD && bash scripts/test.sh | tail -3

```
532fcca206e32f102c778601d32588e780880f26

SUMMARY: planned=1317 passed=1317 failed=0
RESULT: PASS
```
