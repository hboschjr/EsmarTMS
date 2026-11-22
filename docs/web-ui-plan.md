# Web UI plan (for Herman's OK, no code yet)

**Status:** plan only; no application code until Herman approves. Synthetic build data only.  
**Basis:** UI decisions, plan v3, PR3 decisions and all 26 migrations at main `7751bc7`.

> Planned by Kimi CLI (K3.1 Pro, thinking high) from a code-only kit of main `7751bc7` plus decision notes; reviewed and lightly edited by Tommy (cancel-in-UI-1 wording, no-UI roles, Hermes note). **No application code in this PR.**

## 0. Fixed decisions (Herman 22 Nov 21:47 SAST, Max)

- Separate login area in this repo (`web/`), tested fully on Cloudflare's free `*.pages.dev` address. No DNS change; a move to Esmar's domain needs Herman's OK.
- Database stays on the Supabase build project (test data only). The browser only ever uses the public anon/publishable key; RLS is the access control. The service-role key never goes in the front end, the repo, or Cloudflare static files.
- Roles: Finance, Administration, Operations, Management. Hermes is an admin-only automation account with no money and no UI.
- The first screen PR includes the closure pop-up with Herman's exact wording: “Are you sure you would like to mark this as delivered? As this cannot be edited.”
- KISS, Cloudflare free tier, R0.

## 1. Stack and repository layout

| Option | Assessment |
|---|---|
| Plain HTML + vanilla JS ES modules, no build | Least tooling, but weaker type checking, test setup and dependency management as screens grow. |
| **Vite + vanilla TypeScript** | Small static output, no framework complexity, strong testability and straightforward bot-maintainable modules. |
| Small framework such as Preact | Useful for complex state, but unnecessary dependencies and abstraction for these CRUD/workflow screens. |

**Choose Vite + vanilla TypeScript**, with `supabase-js`, Vitest and Playwright as pinned development dependencies.

- Put the application in `web/`; Pages publishes **`web/dist` only**, never the repository root.
- Keep routes, Supabase access, reusable DOM components and styles in small separate modules; bundle all runtime dependencies locally.
- Build-time public config: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`. The anon/publishable key is public by design; none is a secret.
- Configure production and preview values separately in Pages. Do not hard-code project URLs or site URLs in application modules.
- Put Pages `_headers` in `web/public/_headers`, so the build copies it into `dist`.

## 2. Authentication and role routing

- Use Supabase Auth email/password with `signInWithPassword`; never call `signUp`. Open sign-ups remain OFF.
- Herman creates Auth users and their `app_users` rows; Management may maintain other users’ role rows. The browser cannot create Auth users because that would require privileged credentials.
- Persist and auto-refresh the Supabase session, react to auth-state changes across tabs, and provide explicit logout.
- After login, select only `role, active` from the caller’s own `app_users` row. Never read Auth metadata or JWT role claims.
- Default routes: Operations → loads; Administration → customers; Finance → loads/financials; Management → loads. All routes still check the fetched role.
- Missing, inactive or unauthorised `app_users` row: show no navigation or business data—only “No access; contact Management” and Logout. The same applies to the `hermes`, `customer` and `transporter` roles (they exist in `app_role` but get no UI in phase 1).
- Reset password with `resetPasswordForEmail`, redirecting to the configured `/reset-password`; establish the recovery session and call `updateUser` for the new password.
- Configure Supabase Site URL and exact redirect URLs for the production `pages.dev` address and the stable test branch preview. Do not allow arbitrary preview redirects.
- No custom idle timeout initially; use Supabase session expiry and logout unless Herman requires one.

## 3. Screens and current-schema fit

Roles below are Finance/Administration/Operations/Management (**F/A/O/M**). UI restrictions supplement RLS; they never replace it.

| Screen | Status | Read/write roles and current columns |
|---|---|---|
| Load register/detail and leg/load closure | **NOW — UI-1/2** | F/A/O/M read; O/M write. `loads`: `id, loadcon, kind, status, customer_id, load_value_zar, related_load_id, notes, created_by, created_at, edit_reason`; `legs`: `id, load_id, seq, transporter_id, vehicle_id, delivery_date, status, edit_reason` plus read-only `git_snapshot_policy_number, git_snapshot_cover_limit_zar, git_snapshot_expiry`. |
| Leg financial entry | **NOW — UI-2** | F/M read/write all; O reads/writes only own unlocked rows; A none. `leg_financials`: `leg_id, customer_rate_share, customer_currency, transporter_cost, cost_currency, usd_zar_rate, rate_date, rate_source, entered_by, locked_at, locked_by`. No client-side margin calculation. |
| Customers, contacts and POD templates | **NOW — UI-4** | F/A/O/M read; A/M write. Customers: organisation/Sage/registration/VAT/address/audit fields. Contacts: `customer_id, full_name, email, phone, job_title, is_primary`. Templates: `customer_id, document_type, mandatory, display_order`. |
| Transporters, trucks and drivers | **NOW — UI-5** | F/A/O/M read; A/M write; F only completes schedule confirmation. Include transporter approval/payment metadata, registration/VAT/address; vehicle registration, GIT policy/insurer/cover/expiry/contingent expiry; driver name/licence/expiry/phone. |
| Compliance documents and upload | **NOW — UI-6** | F/A/O/M read; A/M insert/update permitted metadata and upload. Use `compliance_documents` ownership, type, expiry, bucket/object, filename and upload fields. Insert the row first, then upload; corrections require a new row and object. |
| Approval requests | **NOW — UI-7** | All office roles read/create; M decides transporter approval; F/M decides payment-schedule confirmation; requester cannot decide or complete their own request. Display operation, target, requester, status, decision, note and consumption metadata. |
| GIT overrides | **NOW — UI-3** | Office roles read; M inserts only. Form accepts `leg_id, reason` and optional `granted_vehicle_id, granted_value_zar, granted_delivery_date`; policy snapshots, creator and voiding fields are server-owned/read-only. |
| User administration | **NOW — UI-8** | M manages other users’ `app_users` rows; nobody edits their own role/active/association. Auth-account creation remains Herman’s out-of-band task. |
| Audit viewer | **NOW — UI-8** | M read-only access to `audit_log` timestamp, actor/role, table, record, action and old/new JSON. No editing interface. |
| Full operational load fields and milestones | **LATER — needs back-end PR** | Missing: customer reference/request/commercial requirements, depot/controller/loadcon-sent fields, leg loading/offloading addresses, `legs.driver_id`, and `leg_milestones`. Do not present disabled fake fields. |
| POD completion, office POD upload and margin screens | **LATER — plan PR4** | No leg POD snapshots or POD document tables exist. `leg_margins` exists, but margin UI remains deferred with PR4; finance-run functionality also needs later back-end work. |
| GIT 30-day expiry list | **LATER** | Fields exist, but plan v3 explicitly defers this list; other compliance alerts/blocking remain phase 2. |
| CSV/Excel export, Hermes, Winfreight copy | **LATER** | Wait for plan PR5/PR6/PR7 respectively. Hermes never receives a UI login or screen. |

## 4. GIT and lock UX

- On every refused write, display the server’s `error.message` unchanged near the attempted action. Also re-read after writes and treat an unexpected zero-row result as “No change was saved”; never report success locally.
- Management’s GIT flow: read the refusal, open the override form, enter a reason and exact truck/value/date, save the override, then retry the original operation. A changed truck, value, date or policy requires a fresh grant.
- Before **every leg or load delivery**, show Herman’s exact text, without substitution:  
  **“Are you sure you would like to mark this as delivered? As this cannot be edited.”**
- The dialog requires an explicit confirmation, defaults focus to cancellation, disables duplicate submission, and leaves the record open if the server refuses.
- Cancellation also permanently locks. Use a separate proposed wording—**“Are you sure you would like to mark this as cancelled? As this cannot be edited.”**—only after Herman confirms it. Load cancellation closes open legs; already delivered legs remain delivered.
- Delivered/cancelled rows cannot reopen, be deleted or accept new legs. Non-Management users receive read-only views.
- Management locked-row edit: one form containing the changed fields and a fresh written reason, sent as `edit_reason` in the same update. Require at least ten visible characters including a letter/digit; the server remains authoritative.
- The Management switch is server-only and has no UI toggle. Show the server’s switch-off refusal. GIT-affecting edits are rechecked against delivery-date snapshots and bound overrides; every successful edit is audited as `delivered_edit`.
- Current `leg_financials` rules remain independent after delivery; do not incorrectly label those rows delivered-locked.

## 5. UI PR split

| PR | Content | Tests and Dennis’s checks |
|---|---|---|
| **UI-1** | Static shell, auth/reset/logout, role routing, minimal load/leg read view, delivered closure of a leg and of a load for O/M behind the exact pop-up, server errors, headers. The pop-up is one shared confirm step used by **every** closing action; leg/load cancel joins UI-1 behind the same confirm step once Herman confirms the cancel wording (question 1), otherwise it lands in UI-2. | Failing tests first; all-role routing, no-row/no-metadata access, exact dialog text, close/reload proof, refusal/zero-row handling, build scan, noindex, a11y/responsive. Dennis inspects `dist`, public config and preview; no service key or DB change. |
| **UI-2** | Load/leg create/edit, financial entry, activation and cancellation. | Role writes, LC/ML counts, decimal-string handling, USD rate rules, GIT-on-edit, cancellation locks and confirmed cancel wording. Dennis checks no client rule bypass or margin. |
| **UI-3** | Management GIT override and locked-row edit-with-reason flows. | Override binding/voiding, fresh reason, switch-off/refusal text, no reopen/delete/new leg, audit evidence. Dennis exercises Management and non-Management paths. |
| **UI-4** | Customers, contacts and POD checklist templates. | CRUD role matrix, required fields, template uniqueness/order, XSS payload rendering. Dennis confirms templates are not represented as leg POD snapshots. |
| **UI-5** | Transporters, trucks and drivers. | Role matrix, ownership constraints, GIT fields, server-stamped metadata. Dennis checks no approval occurs merely through editing/upload preparation. |
| **UI-6** | Compliance metadata, private upload and signed-URL reading. | Row-first upload, role/path restrictions, no overwrite/delete, failed-upload state, private URLs and unsafe filenames. Dennis checks real Storage behaviour on build data. |
| **UI-7** | Approval preparation/decision/final steps and payment-schedule confirmation. | Self-approval refusal, single use, correct decider/final actor, Finance’s narrow write rights. Dennis traces the complete two-person flows. |
| **UI-8** | Management user administration and audit viewer. | No self-escalation, Auth metadata irrelevance, read-only audit, safe JSON rendering. Dennis verifies Auth creation is not attempted in-browser. |
| Later | PR4 POD/margin UI; PR5 export UI; optional PR7 copy support. | Build only after the corresponding back-end contract and tests exist. Hermes remains excluded. |

## 6. Testing

- Rule 15 applies: write failing tests before changes touching numbers, money, data or security; preserve the existing SQL suite and run `scripts/test.sh` for every UI PR.
- Vitest covers auth/role reducers, validation, decimal-as-string handling, error/zero-row mapping and safe DOM components; Playwright covers complete browser workflows.
- Run Playwright against the Cloudflare branch preview and the Supabase **build project only**, using synthetic fixtures and one test user per role created by Herman/Tommy.
- Test credentials exist only in CI environment variables, never source, screenshots, traces or logs. No service-role key in browser tests or CI.
- E2E must prove each role’s allowed/forbidden actions, session/logout/reset, no-`app_users` behaviour, closure wording, GIT/lock refusals and persistence after reload.
- CI quietly greps the built output for service-role markers and configured secret values; fail without printing matched secrets. The public anon key is expected.
- Check meta `noindex,nofollow` and `X-Robots-Tag: noindex, nofollow` on the deployed preview.
- Run automated accessibility checks plus keyboard/focus, labelled-form, contrast and responsive checks at phone, tablet and desktop widths.

## 7. Security

- Browser and Pages receive anon/publishable credentials only; RLS, grants and triggers remain the access-control boundary.
- `_headers`: restrictive CSP allowing only self and the configured Supabase HTTPS origin, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, nosniff, referrer policy and noindex headers.
- No third-party runtime scripts, fonts or CDNs. Pin and bundle dependencies; if an unavoidable external asset appears, pin it with SRI and obtain review.
- Render data with `textContent`/safe DOM APIs; never use `innerHTML` with database, Auth, filename or audit data.
- Onboarding Storage is private; use short-lived signed URLs only, never public object URLs. No object update/delete controls.
- Keep environment values and credentials out of CI logs; Hermes is never a UI user.

## 8. Deployment

- Use **git-connected Cloudflare Pages** for the simplest automatic branch previews; Wrangler from CI is a fallback, not an additional runtime service.
- Pages project root `web`, build `npm ci && npm run build`, output `dist`; publish no other directory.
- Tommy prepares the configuration; deployment ownership is **per Herman/Max** and flagged below. Dennis links the build site at UI-1.
- No Cloudflare Access and no DNS change. A later Esmar-domain move requires Herman’s OK, new public site config and updated Supabase Auth URLs.

## 9. Cost

Target **R0 for build/test**. Confirm current provider limits at setup: Pages free includes 500 builds/month/account, one concurrent build, 20,000 files/site, 25 MiB/file and unmetered static requests/bandwidth. Supabase free provides approximately 500 MB database, 1 GB Storage and 5 GB egress, but can pause when idle and has no backups. It remains synthetic-only; live business data and any Supabase Pro spend require separate approval.

## 10. Questions for Herman

1. Confirm the proposed cancellation wording above, separately for leg and load if needed.
2. Is Supabase’s normal session expiry sufficient, or is an inactivity timeout required?
3. Confirm git-connected Pages deployment by Tommy, with Dennis publishing the preview link, or name another owner.
4. Should the missing load/address/milestone fields receive a small back-end PR before UI-2, or remain later?
5. Back-end note, not UI: the PR1 `loads_select` policy still lets the `hermes` role read loads (including `load_value_zar`). Plan v3 says Hermes has no money access, so this should be tightened in the next back-end PR (PR6 defines Hermes' real access). Agree?

## 11. UI-1 step list

1. Add failing auth, role-routing, closure-dialog and security tests.
2. Create the Vite/TypeScript static shell and public environment validation.
3. Add login, recovery, logout, session handling and no-access behaviour.
4. Add the minimal role-aware load/leg list and detail view.
5. Add leg/load delivery actions with Herman’s exact dialog and server-result handling.
6. Add `_headers`, noindex, responsive styling and accessibility fixes.
7. Build, scan `dist`, run unit/SQL tests, then run Playwright on the preview.
8. Give Dennis the preview, test evidence and rollback notes; make no DB or DNS change.

---

## Appendix: proposed description for the later UI-1 PR (not this PR)

**Branch:** `tommy/tms-ui-1-load-closure`  
**Title:** UI-1: staff login and minimal load/leg delivery screen

### Summary

Add the first static TMS interface under `web/`: Supabase email/password login and reset, session/logout handling, role lookup exclusively from `app_users`, role-aware routing, and a minimal load/leg screen. Operations and Management can mark a leg or load delivered only after the exact required confirmation; Finance and Administration receive read-only views.

### Scope

- Vite + vanilla TypeScript; browser-bundled `supabase-js`; Pages output restricted to `web/dist`.
- Public Supabase URL/anon key and site URL supplied through build config.
- Exact delivery wording: **“Are you sure you would like to mark this as delivered? As this cannot be edited.”**
- Server GIT/lock refusal text shown unchanged; zero-row writes are not treated as success.
- No-access page for missing/inactive roles; no Auth-metadata authorisation.
- CSP/security/noindex headers and responsive, keyboard-accessible layout.

### Explicitly excluded

Load editing, cancellation, onboarding, uploads, approvals, POD completion, margin, exports, Hermes, Winfreight, schema changes, DNS changes and production data.

### Tests to add and run

Test-first unit/component coverage plus Playwright against the Cloudflare preview and synthetic build project: all four roles, no-`app_users` user, login/logout/reset, exact dialog on both closure routes, successful persistence after reload, server refusals and zero-row handling. Run the existing SQL suite, production build, quiet secret scan, noindex/header checks, accessibility checks and phone/tablet/desktop checks.

### Dennis’s review checklist

Confirm only `dist` is publishable, no service-role credential or test password exists in output/logs, roles never come from Auth metadata, hidden controls are not relied upon for security, both closure paths use the exact wording, and the preview performs real synthetic-data reads/writes under RLS.

### Deployment and rollback

No database migration and no DNS change. Deployment ownership is per Herman/Max; Dennis links the preview after checks. Roll back by reverting the static UI PR; existing data and database rules remain untouched.
