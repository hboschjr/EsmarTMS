// ---------------------------------------------------------------------------
// tests/support/fake-supabase.ts - the FAKE client of the database.
//
// WHY A FAKE
//   The tests of UI-2A ask the questions of the interface against a fake
//   client of Supabase: there is NO network, NO project of Supabase, NO key
//   and NO secret of any kind in this file.  The fake records every chain of
//   calls - the table, the operation, the columns, the payload and the
//   filters - so that a test may prove exactly what the interface asked.
//
// WHAT THE FAKE ANSWERS
//   The answer of the fake is set by the test: fake.rows is the answer of a
//   read (or of a write that changed a row) and fake.error is the refusal
//   of the server.  An error is thrown by the read - a refused read is an
//   ERROR and never an empty list.
//
// THE VALUES
//   There is no secret in this file: the address is https://example.supabase.co
//   and the anon key is the word public-anon-test.
// ---------------------------------------------------------------------------

/** The chain of the calls that the interface made - one read or one write. */
export interface FakeChain {
  /** The table that was asked - "loads", "legs", "leg_milestones", ... */
  table: string;
  /** The operation of the chain. */
  operation: 'select' | 'insert' | 'update' | 'delete';
  /** The columns that were asked - null when none were named. */
  columns: string | null;
  /** The body of a write - undefined for a read. */
  payload: unknown;
  /** The filters of the chain - the column and its value. */
  filters: Record<string, string>;
  /** The order of the read. */
  orders: { column: string; ascending: boolean }[];
}

/** The answer of the fake - the answer of the server. */
export interface FakeAnswer {
  data: unknown;
  error: { message: string } | null;
}

/** The state of the fake - a test may change it while it runs. */
export interface FakeState {
  /** Every chain of the calls - the record of what the interface asked. */
  chains: FakeChain[];
  /** The rows that the fake answers with. */
  rows: unknown[];
  /** The refusal of the server - null when there is none. */
  error: { message: string } | null;
  /** Makes a fresh state. */
  reset(): void;
}

/** The state of the fake of the test that is running. */
export const fake: FakeState = {
  chains: [],
  rows: [],
  error: null,
  reset(): void {
    fake.chains = [];
    fake.rows = [];
    fake.error = null;
  },
};

/** The builder of the fake - the chain of the calls. */
export interface FakeBuilder extends PromiseLike<FakeAnswer> {
  select(columns?: string): FakeBuilder;
  insert(payload: unknown): FakeBuilder;
  update(payload: unknown): FakeBuilder;
  eq(column: string, value: string): FakeBuilder;
  is(column: string, value: string | null): FakeBuilder;
  neq(column: string, value: string): FakeBuilder;
  in(column: string, values: readonly string[]): FakeBuilder;
  order(column: string, options?: { ascending?: boolean }): FakeBuilder;
  limit(count: number): FakeBuilder;
  maybeSingle(): Promise<FakeAnswer>;
  single(): Promise<FakeAnswer>;
  delete(): FakeBuilder;
  then<TResult1 = FakeAnswer, TResult2 = never>(
    onfulfilled?: ((value: FakeAnswer) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2>;
}

/**
 * Keeps only the columns that were asked for - the database answers with the
 * columns of the question and with nothing else.
 *
 * The cast of a column ("load_value_zar::text") names the column of the row
 * with the part in front of the "::".
 *
 * @param row     the row of the fake
 * @param columns the columns that were asked for
 * @returns the row of the columns that were asked for
 */
function project(row: unknown, columns: string | null): unknown {
  if (row === null || typeof row !== 'object') return row;

  if (!columns || columns === '*') return row;

  const source = row as Record<string, unknown>;
  const kept: Record<string, unknown> = {};

  for (const raw of columns.split(',')) {
    const column = raw.trim();

    if (column === '') continue;

    const key = column.split('::')[0].trim();

    if (key in source) kept[key] = source[key];
  }

  return kept;
}

/**
 * The answer of the fake - the rows of the test, or the refusal of it.
 *
 * @param chain   the chain of the calls
 * @param single  whether one row is asked for
 * @returns the answer
 */
function answer(chain: FakeChain, single: boolean): FakeAnswer {
  const error = fake.error;

  if (error) return { data: null, error };

  const rows = fake.rows.map((row) => project(row, chain.columns));

  if (!single) return { data: rows, error: null };

  const first = rows.length > 0 ? rows[0] : null;

  return { data: first, error: null };
}

/**
 * Builds the client of the fake - the client that the module of the
 * database gets.
 *
 * @returns the client
 */
export function fakeClient(): { from(table: string): FakeBuilder } {
  return {
    from(table: string): FakeBuilder {
      const chain: FakeChain = {
        table,
        operation: 'select',
        columns: null,
        payload: undefined,
        filters: {},
        orders: [],
      };

      const builder: FakeBuilder = {
        select(columns?: string): FakeBuilder {
          chain.columns = columns ?? '*';

          return builder;
        },
        insert(payload: unknown): FakeBuilder {
          chain.operation = 'insert';
          chain.payload = payload;

          return builder;
        },
        update(payload: unknown): FakeBuilder {
          chain.operation = 'update';
          chain.payload = payload;

          return builder;
        },
        eq(column: string, value: string): FakeBuilder {
          chain.filters[column] = value;

          return builder;
        },
        is(column: string, value: string | null): FakeBuilder {
          // a NULL is a filter of its own - it is written as "is.null" so
          // that it never looks like the value of a column
          chain.filters[column] = value === null ? 'is.null' : `is.${value}`;

          return builder;
        },
        neq(column: string, value: string): FakeBuilder {
          chain.filters[column] = `neq.${value}`;

          return builder;
        },
        in(column: string, values: readonly string[]): FakeBuilder {
          chain.filters[column] = `in.(${values.join(',')})`;

          return builder;
        },
        order(column: string, options?: { ascending?: boolean }): FakeBuilder {
          chain.orders.push({ column, ascending: options?.ascending !== false });

          return builder;
        },
        limit(): FakeBuilder {
          return builder;
        },
        maybeSingle(): Promise<FakeAnswer> {
          fake.chains.push(chain);

          return Promise.resolve(answer(chain, true));
        },
        single(): Promise<FakeAnswer> {
          fake.chains.push(chain);

          return Promise.resolve(answer(chain, true));
        },
        delete(): FakeBuilder {
          // THE INTERFACE NEVER DELETES - a milestone is never deleted and no
          // load and no leg is ever deleted.  A delete that reaches the fake
          // is a bug of the interface and it fails the test loudly.
          chain.operation = 'delete';

          throw new Error(`the interface may not delete a row of ${table}`);
        },
        then<TResult1 = FakeAnswer, TResult2 = never>(
          onfulfilled?: ((value: FakeAnswer) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ): PromiseLike<TResult1 | TResult2> {
          fake.chains.push(chain);

          return Promise.resolve(answer(chain, false)).then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
  };
}

/**
 * The chains of the calls of one table.
 *
 * @param table the table
 * @returns the chains
 */
export function chainsOf(table: string): FakeChain[] {
  return fake.chains.filter((chain) => chain.table === table);
}

/**
 * The LAST chain of the calls of one table - the write that was made.
 *
 * @param table the table
 * @returns the chain, or null when there was none
 */
export function lastChainOf(table: string): FakeChain | null {
  const chains = chainsOf(table);

  return chains.length > 0 ? chains[chains.length - 1] : null;
}
