# The interface of the TMS (UI-1)

The first interface of the TMS: the staff signs in, the role decides the
screen, and Operations and Management may close a load or a leg behind the
exact confirm of Herman.

It is a static site: Vite, plain TypeScript and `supabase-js`.  The build
lands in `web/dist` and **only** `web/dist` is published.

**Administration lands on the loads list** until the customers screen
(UI-4) exists.

---

## How to run it

```bash
cd web
npm ci

# the three public values of the build (see below)
export VITE_SUPABASE_URL="https://<project>.supabase.co"
export VITE_SUPABASE_ANON_KEY="<the public anon key>"
export VITE_SITE_URL="https://<project>.pages.dev"

npm run dev      # the development server
npm test         # the unit tests (vitest)
npm run build    # the production build into dist/
npm run check:secrets   # the quiet scan of the built bundle
npm run e2e      # the browser tests - they need the preview, see below
```

`npm run build` writes `dist/_headers` with the origin of Supabase in the
`connect-src` of the policy of the site.  The build **fails** when the
placeholder of the origin is still there.

---

## The three public values

| Variable | What it is | Public? |
|---|---|---|
| `VITE_SUPABASE_URL` | the address of the Supabase project | yes |
| `VITE_SUPABASE_ANON_KEY` | the public anon key (public by design) | yes |
| `VITE_SITE_URL` | the address of the site - the base of the link of the password reset | yes |

There is **no other** value.  `web/` carries no secret, no service-role key
and no database URL, under any name.  `npm run check:secrets` scans the built
bundle for the service-role JWT, the secret-key prefix, the plain text of the
service role, a `postgres://` URL and the value of the three environment
variables in which a secret may sit - and it prints the name of the file and
the name of the rule and nothing else, so that a real key can never end up in
a log or in a pull request.

In Cloudflare Pages the three values are **build variables** (public) of the
production and of the preview - never secrets.

---

## The money

The value of a load is **money of South Africa** and it is shown as
`R400 000.00` - no space after the `R`, a **no-break space** between the
thousands, a **full stop** as the decimal point and **always two decimals**.

**The interface NEVER rounds an amount.**  The rounding is the work of the
**database** (the function `private.round_zar` - only the third decimal
decides) and the interface only shows what the database sends.  A value with
**more than two decimals** is not a stored amount: the browser shows a
**dash** and it never makes up a number.

**THE RULE FOR THE FORMS THAT COME** (the interface has no money input yet):
the amount is sent **as it was typed, as a string** - and the database rounds
it.  The form may not round, may not use `toFixed`, may not use
`Intl.NumberFormat` and may not parse the amount into a float: the test
`web/tests/no-js-rounding.test.ts` watches every file of `web/src` for those
names and there is **no allow-list**.

The whole rule of the money - the rounding, the conversion of a currency, the
display and the note of the export of Sage - is in
[`../docs/money.md`](../docs/money.md).

---

## Dennis's three rules

1. **The roles choose the screens, RLS guards the data.**  The role is read
   from the ONE row of `public.app_users` that belongs to the caller
   (`role, active` only) - never from `user_metadata`, never from
   `app_metadata`, never from a claim of the token.  The role decides which
   screens and which buttons are shown; the RLS, the grants and the triggers
   of the database remain the real guard.  No control of the interface is
   relied upon for the security.
2. **No secret in `web/`.**  Only the three public values above.  The bundle
   is scanned on every pull request.
3. **The Hermes `load_value_zar` fix is a must-fix before go-live.**  It goes
   back to Herman before the launch - it is NOT part of UI-1.

---

## The rule of the allowed redirects

The **Site URL** of Supabase Auth is the exact production address
(`https://<project>.pages.dev`) and the list of the allowed redirects holds
**that exact address and `localhost` for the development server - nothing
else**.  Never a wildcard such as `*.pages.dev`.

A preview therefore gets **no** reset link: a reset that is asked for on a
preview lands on the production address.  Only the production address is in
the list, and the address of the site (`VITE_SITE_URL`) is the base of the
link of the reset.

---

## The recovery of the password (the flow of PKCE)

The client of Supabase is built with the flow of **PKCE** (`flowType:
'pkce'`).  The link of the reset carries a **code** and not a token: the SDK
exchanges the code for the session and the token never travels in the
address of the browser.

The **code verifier** lives in the browser that asked for the reset.  A link
that is opened in **another browser** can therefore never be exchanged: the
page of the new password says so - it asks for the link to be opened in the
browser where the reset was asked for, or for a new link - and it never
shows a form that could not work.

The page of the new password does not **guess** why a link does not work: it
reads the result of the exchange of the code, and the reasons are told
apart.  The decision is a **pure function** (`src/reset-link.ts`) - it is
tested without a browser (`web/tests/reset-link-state.test.ts`).

* The **code verifier is not in this browser** - the link was opened
  somewhere else: the page asks for the link to be opened in the browser
  where the reset was asked for, or for a new link.
* The **link is not a link of PKCE** - an **implicit** link with
  `#access_token` in the address, for instance.  The SDK refuses it with
  `AuthPKCEGrantCodeExchangeError` ("Not a valid PKCE flow url.") - and that
  error carries the status 500, so the old rule of the retryable errors read
  it as a server in trouble.  The link can never be exchanged, whatever the
  state of the connection is: the page says "This reset link is invalid or
  expired. Request a new one."
* The **exchange failed** - the link has expired or it was used already
  (the server refuses the code, or the link comes back with an
  `error_code`): the page says "This reset link has expired or was already
  used. Ask for a new link on the sign-in page."
* The **exchange could not be checked** - the network is broken or the server
  is down (`AuthRetryableFetchError`, or an answer without a status): the
  page says "The reset link could not be checked. Check your connection and
  open the link again."  The link did **not** expire - it was never checked.
  The message of the connection is ONLY for a real failure of the network.

With any of them the page shows **no form** - a form that could never work
is worse than no form - and it shows no form even when another session is
signed in on the same browser.

The event `PASSWORD_RECOVERY` of the SDK is handled like every other event
of the session: the page of the new password is shown with the session of
the recovery.

---

## The browser tests (Playwright)

`web/e2e/ui1.spec.ts` and `web/e2e/seed.sql` are the browser tests of UI-1.
They are **not** part of CI: they need a real Supabase Auth and the
Cloudflare branch preview.

**Tommy runs them by hand against the preview**, with the build project of
Supabase (synthetic data only).  The variables of the environment are the
only thing that they read:

```
E2E_BASE_URL                          the address of the preview
E2E_OPERATIONS_EMAIL / _PASSWORD      the test user of the role
E2E_MANAGEMENT_EMAIL / _PASSWORD
E2E_FINANCE_EMAIL / _PASSWORD
E2E_ADMINISTRATION_EMAIL / _PASSWORD
E2E_NOACCESS_EMAIL / _PASSWORD
```

A test whose variables are missing skips itself.  **No credential is ever
printed, never written to a file and never kept in the traces, the
screenshots or the logs** - the Playwright configuration turns the trace, the
screenshot and the video off.

The seed (`web/e2e/seed.sql`) holds the synthetic data of the tests: **eight
load scenarios** with their legs.

* `E2E deliver` - an active LC load with one active leg that CAN be
  delivered (a valid GIT cover above the value of the load);
* `E2E cancel` - an active LC load with one active leg that CAN be
  cancelled;
* `E2E git-block` - an active LC load whose leg CANNOT be delivered: the
  cover of its truck is below the value of the load, so the GIT invariant
  refuses the delivery with `GIT: load value exceeds cover`;
* `E2E leg-deliver` and `E2E leg-cancel` - the LEG of the load may be
  delivered or cancelled on the page of the detail;
* `E2E detail-deliver` and `E2E detail-cancel` - the LOAD may be delivered
  or cancelled from the page of the detail;
* `E2E mgmt-deliver` - MANAGEMENT delivers the LOAD from the list;
* `E2E ui4 customer` - a SYNTHETIC customer with ONE contact and with ONE
  document of the checklist of its documents - the rows that the browser tests
  of UI-4b read and that they change.  It is the scenario of PR #16 (UI-4b)
  and it tops up like every other scenario: it is inserted only when it is
  missing.

The seed must be **idempotent**: it has to top up and not double.

* the shared rows - the customer, the transporter and the two trucks - are
  LOOKED UP first and are inserted only when they are missing (the customer
  by its name and its sage_code, the transporter by its name and its
  sage_code - the one with the LOWEST id, and the trucks by their
  registration AND by the transporter of the seed);
* every scenario inserts its load and its leg only when there is no ACTIVE
  load with those notes whose legs are all active;
* the seed never UPDATES and never DELETES a row that is locked (a
  delivered or a cancelled row): a load that a test closed stays closed and
  the seed adds a NEW load for the scenario instead of touching the closed
  one - so the tests find their rows by the notes and take the open one.

**THE ROWS THAT THE BROWSER TESTS READ ARE KEYED BY THE DAY.**  A row that
the tests of UI-3 and of UI-5 read is found by a key that carries the day of
Johannesburg of the run: the dedicated low-cover truck of UI-3 is
`E2E-UI3-01-<the day>` and the driver of UI-5 is `E2E UI5 Driver <the day>`
with the licence `E2E-LIC-UI5-<the day>` and the expiry of the day plus 200
days.  A row without a day in its key would be found by a test of every day
that ever ran - the count of the rows would grow and the tests would read a
row of another day.  The key of the day is the day of Johannesburg and not
the day of UTC (MD1).  The seed never updates and never deletes a row that is
already there: every seeded day keeps its own row.

There are **three seed-test scenarios**: the seed of a **fresh** database (the
rows are inserted), the seed of a **legacy** database (the rows are already
there - the seed tops them up and changes nothing) and the seed of a
database whose **fixtures have aged** (the dates of the scenarios of the GIT
hold relative to today).  The script `scripts/test-seed.sh` (from the root of
the repository) applies the seed of the browser tests three times to a
scratch database and says so:

```
scripts/test-seed.sh      # the summary is "SUMMARY: planned=211 passed=211 failed=0"
```

---

## What UI-1 does not do

Load editing, onboarding, uploads, approvals, POD, margin, exports, Hermes,
Winfreight, a change of the schema, a change of DNS and real data are all
OUT of this PR.
