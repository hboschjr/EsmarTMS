# The money of the TMS

The rules of this page are the rules of **Herman** (the 23rd of November) and
they are the rules of the **database** - not the rules of a screen and not the
rules of a spreadsheet.

**This page is a NOTE.**  There is no export code yet: the export of Sage is
written down here so that the rule is known before the code is written.

---

## 1. The rule of the rounding

> An amount is **ROUNDED**, never refused, to two decimals, and **ONLY THE
> THIRD DECIMAL DECIDES**: five or more rounds up, anything below five is
> dropped, and **nothing after the third decimal counts**.

| the amount as it is typed | the amount as it is stored |
|---|---|
| `1.005` | `1.01` |
| `2.675` | `2.68` |
| `1.045` | `1.05` |
| `400000.125` | `400000.13` |
| `1.00499` | `1.00` |
| `1.00500` | `1.01` |
| `-0.004` | `0.00` |
| `-0.005` | `-0.01` (and it is refused where a rule of the no-negatives exists) |

The rule lives in **ONE function** of the database:

```sql
private.round_zar(v numeric) returns numeric
  language sql immutable set search_path = ''
as $$
  select round(trunc(v, 3), 2)
$$;
```

The `trunc` cuts the value at the **third** decimal and the `round` takes that
third decimal to the second - so the third decimal decides and the fourth and
the fifth are dropped.  The function is `immutable` (the same value always
gives the same amount), its search path is empty and **no application role
may execute it** - the triggers of the database call it.

Every money column of the schema `public` is a **plain `numeric`**, it
carries the check

```
<table>_<column>_2dp:  <column> = round(<column>, 2)
                        and (abs(<column>) < 1000000000000
                             or <column> = 'NaN'::numeric)
```

A **NaN** is storable: the audit of the delivered legs has to be able to see
a NaN cover (a NaN cover is a breach of the invariant of the delivery) and
the `numeric(14,2)` of before accepted it.  An **Infinity** is NOT storable:
the `numeric(14,2)` of before refused it ("numeric field overflow"), so no
legacy amount can carry one and the check refuses it - a `-Infinity` as well.

and a trigger (`a00_round_money`) that rounds the value of `NEW` **before
every other trigger of the table** - so that every guard of the table sees
the rounded value.  The rule of the no-negatives keeps its meaning and gets
sharper: a value that rounds to zero is not negative any more, and a value
that rounds away from zero is refused by the check.

Every money column of the schema `public` carries a second check - the check
of the **no-negatives** - and its name is `<table>_<column>_check`:

```
legs_git_snapshot_cover_limit_zar_check:
  git_snapshot_cover_limit_zar is null
  or (git_snapshot_cover_limit_zar >= 0
      and git_snapshot_cover_limit_zar < 'Infinity')

git_overrides_granted_cover_limit_zar_check:
  granted_cover_limit_zar is null
  or (granted_cover_limit_zar >= 0
      and granted_cover_limit_zar < 'Infinity')
```

* a **negative** amount is refused - a cover of `-0.01` is not a cover;
* a **NULL** is allowed - a leg without a cover and an override without a
  cover are both legal;
* the two columns that are **copies** of a checked money column (the snapshot
  of a leg and the granted cover of an override) carry the rule as well:
  they were added without one, so a direct write could store `-0.01` (the
  rounding of Herman gives `-0.01` of `-0.005`) or any other negative cover.

### The NaN of a money column

PostgreSQL ranks a `NaN` **above every number**, and that is the whole
story:

| the comparison | the answer |
|---|---|
| `'NaN'::numeric >= 0` | **TRUE** |
| `'NaN'::numeric < 'Infinity'` | **FALSE** |

A check that says only `>= 0` would therefore **accept** a NaN.  The money
columns of the database do **not** accept one: their check says
`>= 0 AND < 'Infinity'` and the second half is FALSE for a NaN - so a NaN is
**refused** by the loads, the trucks, the financials and the granted value.
The check of the no-negatives is written in the same shape, so a NaN is
refused there as well.

The check of the two decimals lets a NaN through on purpose: the audit of the
delivered legs has to be able to **see** the NaN cover of a legacy row.  The
two rules together say: a NaN is not an amount and no NEW write may store
one - but a legacy row may still carry one, and the audit has to see it.

### The upgrade of a database that carries a negative cover

The checks of the no-negatives are added **NOT VALID** and a `DO` block
validates them **only when no row breaks them**:

* a legacy row that carries a negative cover (or a NaN) never makes the
  migration fail;
* the migration raises a **NOTICE** that names the count and the first ids of
  the rows that break the rule (the audit of the delivered legs reports those
  legs as well);
* every **new** write is checked all the same;
* a fresh install and an upgrade of clean data both end **VALIDATED** - the
  schema of the upgraded database is the schema of the fresh one.

**`NOT VALID` skips the check of the LEGACY ROWS ONLY.**  PostgreSQL
enforces the constraint on every row that is written AFTER the constraint was
added.  A legacy row that carries `-0.01` may therefore not be edited by an
ordinary statement - the write is refused by the check and the row keeps its
value - while the cancellation route (the route that the office uses to close
a load) still works.

### What the clean-up DOES change - and what it may NOT do

The clean-up is **not** a migration that never changes a row and never fails.
Two facts are true, and both of them are proved by the upgrade test
(`tests/upgrade.sh`, the assertions M-U3 to M-U8):

* **the money of the seven columns is ROUNDED IN PLACE.**  Every one of them
  becomes a plain `numeric` with `USING private.round_zar(...)`, and the rule
  of Herman rounds it to two decimals (only the third decimal decides).  A
  legacy amount with more decimals is REWRITTEN by the migration - it is
  rounded, never refused.
* **an override that is out of range ABORTS THE WHOLE MIGRATION.**  The check
  of the two decimals of the column requires `abs(v) < 1000000000000` and
  refuses an infinity, and the migration is ONE transaction: the check fails,
  the transaction is rolled back and the database is left exactly as it was
  (the value of the legacy row and the schema are both unchanged).

The negative and the NaN of a **copied** cover are the other half of the
story: the section of the no-negatives neither aborts on them nor rewrites
them - they stay in the row and the audit reports them.

**The pre-flight of an upgrade.**  Before the clean-up is applied, the two
columns of the overrides have to be looked at - the predicate is READ ONLY:

```sql
-- the pre-flight of the two columns of the overrides: an Infinity, or an
-- amount that is out of the range of the column, aborts the clean-up
select id, granted_value_zar, granted_cover_limit_zar
  from public.git_overrides
 where (granted_value_zar is not null
        and (granted_value_zar in ('Infinity'::numeric, '-Infinity'::numeric)
             or (granted_value_zar <> 'NaN'::numeric
                 and abs(round(trunc(granted_value_zar, 3), 2)) >= 1000000000000)))
    or (granted_cover_limit_zar is not null
        and (granted_cover_limit_zar in ('Infinity'::numeric, '-Infinity'::numeric)
             or (granted_cover_limit_zar <> 'NaN'::numeric
                 and abs(round(trunc(granted_cover_limit_zar, 3), 2)) >= 1000000000000)));
```

An empty result means that the clean-up may be applied.  A row in the result
means that the migration ABORTS: the value has to be corrected by the office
before the clean-up is applied - the migration itself never repairs it.

The money columns are:

| the table | the column |
|---|---|
| `public.loads` | `load_value_zar` |
| `public.transporter_vehicles` | `git_cover_limit_zar` |
| `public.legs` | `git_snapshot_cover_limit_zar` |
| `public.leg_financials` | `customer_rate_share` |
| `public.leg_financials` | `transporter_cost` |
| `public.git_overrides` | `granted_value_zar` |
| `public.git_overrides` | `granted_cover_limit_zar` |

**Two columns are NOT money and they are left alone:**

* `public.leg_financials.usd_zar_rate` is a **rate** (numeric(12,6)) and it
  is not rounded;
* `public.leg_margins.margin_zar` is a **view** and not a stored column - it
  is the result of the arithmetic of the view and it is not rounded either.

---

## 2. The conversion of a currency happens in SQL

A rate is multiplied with an amount **in the database**, in `numeric` and
never in a float:

```sql
-- 18.5 * 1.0335 = 19.11975 - and the amount that is stored is 19.12
select private.round_zar(18.5::numeric * 1.0335::numeric);   -- 19.12
```

The browser never multiplies an amount and never rounds one: the interface
sends the amount as it was typed (as a string) and the database stores what
the rule says.  A float8 is never used for an amount anywhere.

---

## 3. The display

An amount is shown in the interface as **R400 000.00**:

* no space after the `R`;
* a **no-break space** (U+00A0) between the thousands;
* a **full stop** as the decimal point;
* **always two decimals**;
* a negative amount carries its minus in front of the `R` (`-R1 500.50`).

The display is **display only**: `src/format.ts` changes the text of a value
and nothing else - no `toFixed`, no `Math.round`, no `Intl.NumberFormat`
(the test `web/tests/no-js-rounding.test.ts` watches every file of
`web/src` for them).  A value with **more than two decimals** is not a stored
amount: the browser never rounds it and shows a **dash**.

---

## 4. The export of Sage (a note - there is no code yet)

The export of Sage is a machine-to-machine file, and it is **plain**.  The
layout of the file is fixed and every line has the three columns in the same
order:

| the order | the column | the shape of the value |
|---|---|---|
| 1 | **Date** | `dd/mm/yyyy` |
| 2 | **Description** | the text of the line |
| 3 | **Amount** | `400000.00` - **no `R`**, **no thousands separator**, a **full stop** as the decimal point |

The amount of the export is the amount of the database - the same number that
the interface shows as `R400 000.00`, without the decoration of the display.
The export is written in SQL and it reads the columns as they are: the
rounding has already happened (private.round_zar) and the export never
rounds again.
