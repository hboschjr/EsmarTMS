#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# tests/concurrency.sh
#
# 4 parallel psql sessions, 25 loads each, must end up with 100 DISTINCT
# loadcons.  The loadcon number is handed out by the database in a
# BEFORE INSERT trigger using a monthly counter row that is locked with
# INSERT ... ON CONFLICT DO UPDATE ... RETURNING, so no number may be handed
# out twice.
#
# The sessions run as postgres (superuser) - the point of the test is the
# counter, not the RLS.  The runner has already applied the migrations and
# dropped/recreated the database, so a customer row is created here if needed.
#
# Prints exactly one result line:
#   ok - concurrent creation issues 100 unique loadcons
#   not ok - concurrent creation issues 100 unique loadcons (...)
# ---------------------------------------------------------------------------
set -u

PGHOST="${PGHOST:-/tmp}"
PGPORT="${PGPORT:-54329}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-tms_test}"

PSQL=(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Atq -v ON_ERROR_STOP=0)

CUSTOMER_ID='c0000000-0000-4000-8000-0000000000ff'
SESSIONS=4
LOADS_PER_SESSION=25

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# a customer for the new loads (the runner recreates the database every run)
"${PSQL[@]}" -c "insert into public.customers (id, name, sage_code, sage_name)
                  select '${CUSTOMER_ID}', 'Test Concurrency Customer', 'CUST-CONC',
                         'Test Concurrency Customer'
                  where to_regclass('public.customers') is not null
                  on conflict (id) do nothing;" >/dev/null 2>&1

# one psql session per worker, 25 separate statements (=> 25 separate transactions)
for s in $(seq 1 "$SESSIONS"); do
  : >"$work/session_$s.sql"
  for n in $(seq 1 "$LOADS_PER_SESSION"); do
    echo "insert into public.loads (kind, customer_id) select 'LC', id from public.customers where id = '${CUSTOMER_ID}';" >>"$work/session_$s.sql"
  done
  "${PSQL[@]}" -f "$work/session_$s.sql" >"$work/session_$s.out" 2>&1 &
done
wait

total="$("${PSQL[@]}" -c "select count(*) from public.loads where customer_id = '${CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"
distinct="$("${PSQL[@]}" -c "select count(distinct loadcon) from public.loads where customer_id = '${CUSTOMER_ID}';" 2>/dev/null | head -n 1 | tr -d '[:space:]')"

expected=$((SESSIONS * LOADS_PER_SESSION))
if [ "$total" = "$expected" ] && [ "$distinct" = "$expected" ]; then
  echo "ok - concurrent creation issues 100 unique loadcons"
else
  echo "not ok - concurrent creation issues 100 unique loadcons (created=${total:-0} distinct=${distinct:-0} expected=${expected})"
fi
