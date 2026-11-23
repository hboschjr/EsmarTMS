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

The export of Sage is a machine-to-machine file, and it is **plain**:

| | in the export |
|---|---|
| the amount | `400000.00` - **no `R`**, **no thousands separator**, a **full stop** as the decimal point |
| the date | `dd/mm/yyyy` |

The amount of the export is the amount of the database - the same number that
the interface shows as `R400 000.00`, without the decoration of the display.
The export is written in SQL and it reads the columns as they are: the
rounding has already happened (private.round_zar) and the export never
rounds again.
