import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// THE CUSTOMERS, THE CONTACTS AND THE CHECKLIST OF UI-4b.
//
// THE CONTRACT - THE MODULE OF THE CUSTOMERS (web/src/customers.ts)
//
//   It is PURE: it holds the column lists, the bodies of the writes and the
//   refusals of the form.  It talks to no database and it reads no window.
//
//   THE COLUMN LISTS
//     CUSTOMER_COLUMNS  the nine columns of a customer
//     CONTACT_COLUMNS   the nine columns of a contact
//     POD_ITEM_COLUMNS  the seven columns of an item of the checklist
//
//   THE BODIES OF THE WRITES
//     customerInsert(values)             the INSERT of a customer
//     customerUpdate(values, touched)    the UPDATE of a customer
//     contactInsert(customerId, values)  the INSERT of a contact
//     contactUpdate(values, touched)     the UPDATE of a contact
//     podItemInsert(customerId, values)  the INSERT of an item of the checklist
//     podItemUpdate(values, touched)     the UPDATE of an item of the checklist
//
//     THE NAMES ARE THE NAMES OF THE COLUMNS
//       The values of the form speak in the names of the columns of the
//       database (name, sage_code, full_name, display_order, ...) and the
//       body of the write speaks in the very same names.  The set of the
//       fields that the reader touched is a set of those names.
//
//     THE RULES OF EVERY BODY
//       * only the business fields - id, created_by and created_at belong to
//         the server and they NEVER go out;
//       * a blank optional field goes out as a NULL - and a field of SPACES
//         is a blank field too: it goes out as a NULL;
//       * the text goes out AS IT WAS TYPED - it is never trimmed and never
//         shortened;
//       * an update carries ONLY the fields that were touched - a field that
//         was not touched is ABSENT from the body and not a NULL;
//       * an update NEVER carries customer_id - a contact and an item of the
//         checklist stay with the customer that they have.
//
//   THE REFUSALS OF THE FORM
//     validateCustomer(values)  the name needs a letter or a digit
//     validateContact(values)   the full name may not be empty
//     validatePodItem(values)   the document type may not be empty and the
//                               display order is a whole number of 0 or more
//
//   THE NEXT ORDER OF THE CHECKLIST
//     nextDisplayOrder(items) = max(display_order) + 1, and 0 when the list is
//     empty.  It NEVER renumbers the rows that are there.
//
// THE CONTRACT - THE READS AND THE WRITES (web/src/api.ts)
//
//   fetchCustomerList()          the customers in the order of the name and
//                                of the id
//   fetchCustomer(id)            ONE customer
//   insertCustomer(body)         the INSERT of a customer
//   updateCustomer(id, body)     the UPDATE of a customer
//   fetchContacts(customerId)    the contacts of ONE customer - the primary
//                                one first, then the full name and the id
//   insertContact(body)          the INSERT of a contact
//   updateContact(id, body)      the UPDATE of a contact
//   fetchPodItems(customerId)    the items of the checklist of ONE customer -
//                                the display order and then the id
//   insertPodItem(body)          the INSERT of an item of the checklist
//   updatePodItem(id, body)      the UPDATE of an item of the checklist
//
//   EVERY WRITE ANSWERS THE SAME WAY
//     { ok, message, row }: the refusal of the server is shown UNCHANGED
//     (error.message) and a write that changed no row says exactly
//     "No change was saved.".
//
//   THERE IS NO DELETE
//     The database grants no Delete and the interface has no delete: the
//     scan below proves that no chain of the three tables of UI-4b ever
//     carries a delete.
//
// THE RED OF THIS FILE
//   The module of the customers does not exist at the head of the branch: the
//   load of it fails and every test that needs it fails with it.  The reads
//   and the writes of src/api.ts do not exist either: their tests fail as
//   well.  The two scans at the end of the file are green - they are the
//   guard of what must NOT change.
// ---------------------------------------------------------------------------

vi.mock('../src/supabase', async () => {
  const { fakeClient } = await import('./support/fake-supabase');

  return {
    supabase: fakeClient(),
    config: {
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'public-anon-test',
      siteUrl: 'http://localhost:4173',
    },
  };
});

import { chainsOf, fake, lastChainOf } from './support/fake-supabase';

const api = await import('../src/api');

/** The type of the module of the customers. */
type CustomersModule = typeof import('../src/customers');

/**
 * The address of the module of the customers.
 *
 * The address is a NAME and not a literal: the module is loaded WHEN A TEST
 * NEEDS IT, so that a module that is not there fails the test that wanted it
 * and leaves the other tests of this file alone - and the scans at the end of
 * the file run either way.
 */
const SPECIFIER_OF_THE_CUSTOMERS = '../src/customers';

/**
 * The module of the customers.
 *
 * @returns the module of the customers
 */
async function moduleOfTheCustomers(): Promise<CustomersModule> {
  return import(/* @vite-ignore */ SPECIFIER_OF_THE_CUSTOMERS) as Promise<CustomersModule>;
}

/** The columns of a customer - the list of the database. */
const CUSTOMER_COLUMNS =
  'id, name, sage_code, sage_name, registration_number, vat_number, address, created_by, created_at';

/** The columns of a contact - the list of the database. */
const CONTACT_COLUMNS =
  'id, customer_id, full_name, email, phone, job_title, is_primary, created_by, created_at';

/** The columns of an item of the checklist - the list of the database. */
const POD_ITEM_COLUMNS =
  'id, customer_id, document_type, mandatory, display_order, created_by, created_at';

/** The id of the customer of the tests. */
const CUSTOMER_ID = '44444444-4444-4444-8444-000000000004';

/** The id of the contact of the tests. */
const CONTACT_ID = '55555555-5555-4555-8555-000000000005';

/** The id of the item of the checklist of the tests. */
const POD_ITEM_ID = '66666666-6666-4666-8666-000000000006';

/** The wording of a write that changed no row. */
const NO_CHANGE = 'No change was saved.';

/** The refusal of a duplicate document type - the bytes of the database. */
const DUPLICATE_DOCUMENT_TYPE =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_document_type_key"';

/** The refusal of a duplicate display order - the bytes of the database. */
const DUPLICATE_DISPLAY_ORDER =
  'duplicate key value violates unique constraint "pod_checklist_items_customer_display_order_key"';

beforeEach(() => {
  fake.reset();
});

// ---------------------------------------------------------------------------
// THE COLUMN LISTS
// ---------------------------------------------------------------------------

describe('the column lists of UI-4b', () => {
  it('reads the nine columns of a customer', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.CUSTOMER_COLUMNS).toBe(CUSTOMER_COLUMNS);
  });

  it('reads the nine columns of a contact', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.CONTACT_COLUMNS).toBe(CONTACT_COLUMNS);
  });

  it('reads the seven columns of an item of the checklist', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.POD_ITEM_COLUMNS).toBe(POD_ITEM_COLUMNS);
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A CUSTOMER
// ---------------------------------------------------------------------------

describe('customerInsert - the INSERT of a customer', () => {
  it('sends the six business fields and nothing else', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.customerInsert({
      name: 'E2E Test Customer',
      sage_code: 'E2E-CUST-002',
      sage_name: 'E2E Test Customer Two',
      registration_number: 'E2E-REG-002',
      vat_number: 'E2E-VAT-002',
      address: 'E2E Test Address',
    });

    expect(Object.keys(body).sort()).toEqual(
      ['address', 'name', 'registration_number', 'sage_code', 'sage_name', 'vat_number'].sort(),
    );
  });

  it('never sends the fields that belong to the server', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      name: 'E2E Test Customer',
      sage_code: 'E2E-CUST-002',
      id: '44444444-4444-4444-8444-000000000099',
      created_by: 'e2e0000-0000-4000-8000-000000000001',
      created_at: '2026-12-03T08:00:00.000Z',
    };

    const body = customers.customerInsert(values);

    expect(Object.keys(body)).not.toContain('id');
    expect(Object.keys(body)).not.toContain('created_by');
    expect(Object.keys(body)).not.toContain('created_at');
  });

  it('sends a blank optional field as a NULL', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.customerInsert({
      name: 'E2E Test Customer',
      sage_code: '',
      sage_name: '   ',
      registration_number: '',
      vat_number: '',
      address: '',
    });

    expect(body.sage_code).toBeNull();
    expect(body.sage_name).toBeNull();
    expect(body.registration_number).toBeNull();
    expect(body.vat_number).toBeNull();
    expect(body.address).toBeNull();
  });

  it('sends the text as it was typed', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.customerInsert({
      name: '  E2E Test Customer  ',
      address: '  1 Example Road  ',
    });

    expect(body.name).toBe('  E2E Test Customer  ');
    expect(body.address).toBe('  1 Example Road  ');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF A CUSTOMER
// ---------------------------------------------------------------------------

describe('customerUpdate - the UPDATE of a customer', () => {
  it('sends only the fields that the reader touched', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      name: 'E2E Test Customer',
      sage_code: 'E2E-CUST-002',
      address: 'E2E Test Address',
    };

    const body = customers.customerUpdate(values, new Set(['sage_code']));

    expect(Object.keys(body)).toEqual(['sage_code']);
    expect(body.sage_code).toBe('E2E-CUST-002');
  });

  it('sends the clear of an optional field as a NULL', async () => {
    const customers = await moduleOfTheCustomers();

    // THE CLEAR IS A CLEAR - the reader emptied the field of the Sage code
    // and the field is one of the fields that he touched.
    const values = {
      name: 'E2E Test Customer',
      sage_code: '',
      address: 'E2E Test Address',
    };

    const body = customers.customerUpdate(values, new Set(['sage_code']));

    expect(body.sage_code).toBeNull();
  });

  it('sends a field of spaces as a NULL - a blank field is a clear', async () => {
    const customers = await moduleOfTheCustomers();

    // A FIELD OF SPACES IS A BLANK FIELD - there is no text in it.
    const values = {
      name: 'E2E Test Customer',
      sage_code: '   ',
      address: 'E2E Test Address',
    };

    const body = customers.customerUpdate(values, new Set(['sage_code']));

    expect(body.sage_code).toBeNull();
  });

  it('never sends the fields that belong to the server', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      name: 'E2E Test Customer',
      id: '44444444-4444-4444-8444-000000000099',
      created_by: 'e2e0000-0000-4000-8000-000000000001',
      created_at: '2026-12-03T08:00:00.000Z',
    };

    const body = customers.customerUpdate(values, new Set(['name', 'id', 'created_by', 'created_at']));

    expect(Object.keys(body)).not.toContain('id');
    expect(Object.keys(body)).not.toContain('created_by');
    expect(Object.keys(body)).not.toContain('created_at');
  });

  it('sends no field at all when the reader touched none', async () => {
    const customers = await moduleOfTheCustomers();

    const values = { name: 'E2E Test Customer', sage_code: 'E2E-CUST-002' };

    const body = customers.customerUpdate(values, new Set<string>());

    expect(body === null ? [] : Object.keys(body)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF A CONTACT
// ---------------------------------------------------------------------------

describe('contactInsert - the INSERT of a contact', () => {
  it('sends the customer and the five business fields', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.contactInsert(CUSTOMER_ID, {
      full_name: 'E2E Test Contact',
      email: 'contact@example.test',
      phone: 'E2E Test Phone',
      job_title: 'E2E Test Job Title',
      is_primary: true,
    });

    expect(body).toEqual({
      customer_id: CUSTOMER_ID,
      full_name: 'E2E Test Contact',
      email: 'contact@example.test',
      phone: 'E2E Test Phone',
      job_title: 'E2E Test Job Title',
      is_primary: true,
    });
  });

  it('sends a blank optional field as a NULL', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.contactInsert(CUSTOMER_ID, {
      full_name: 'E2E Test Contact',
      email: '',
      phone: '   ',
      job_title: '',
    });

    expect(body.email).toBeNull();
    expect(body.phone).toBeNull();
    expect(body.job_title).toBeNull();
  });

  it('sends a contact that is not the primary one as NOT the primary one', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.contactInsert(CUSTOMER_ID, { full_name: 'E2E Test Contact' });

    expect(body.is_primary).toBe(false);
  });

  it('never sends the fields that belong to the server', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      full_name: 'E2E Test Contact',
      id: '55555555-5555-4555-8555-000000000099',
      created_by: 'e2e0000-0000-4000-8000-000000000001',
      created_at: '2026-12-03T08:00:00.000Z',
    };

    const body = customers.contactInsert(CUSTOMER_ID, values);

    expect(Object.keys(body)).not.toContain('id');
    expect(Object.keys(body)).not.toContain('created_by');
    expect(Object.keys(body)).not.toContain('created_at');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF A CONTACT
// ---------------------------------------------------------------------------

describe('contactUpdate - the UPDATE of a contact', () => {
  it('sends only the fields that the reader touched', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      full_name: 'E2E Test Contact',
      email: 'contact@example.test',
      phone: 'E2E Test Phone',
    };

    const body = customers.contactUpdate(values, new Set(['email']));

    expect(body).toEqual({ email: 'contact@example.test' });
  });

  it('never sends the customer of the contact', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      customer_id: CUSTOMER_ID,
      full_name: 'E2E Test Contact',
      email: 'contact@example.test',
    };

    const body = customers.contactUpdate(
      values,
      new Set(['customer_id', 'full_name', 'email', 'phone', 'job_title', 'is_primary']),
    );

    expect(Object.keys(body)).not.toContain('customer_id');
  });

  it('sends the clear of an optional field as a NULL', async () => {
    const customers = await moduleOfTheCustomers();

    // THE CLEAR IS A CLEAR - the reader emptied the field of the email and
    // the field is one of the fields that he touched.
    const values = { full_name: 'E2E Test Contact', email: '' };

    const body = customers.contactUpdate(values, new Set(['email']));

    expect(body.email).toBeNull();
  });

  it('sends a field of spaces as a NULL - a blank field is a clear', async () => {
    const customers = await moduleOfTheCustomers();

    // A FIELD OF SPACES IS A BLANK FIELD - there is no text in it.
    const values = { full_name: 'E2E Test Contact', email: '   ' };

    const body = customers.contactUpdate(values, new Set(['email']));

    expect(body.email).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE INSERT OF AN ITEM OF THE CHECKLIST
// ---------------------------------------------------------------------------

describe('podItemInsert - the INSERT of an item of the checklist', () => {
  it('sends the customer and the three business fields', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.podItemInsert(CUSTOMER_ID, {
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: '0',
    });

    expect(body).toEqual({
      customer_id: CUSTOMER_ID,
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: 0,
    });
  });

  it('sends the display order as a WHOLE NUMBER and not as a text', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.podItemInsert(CUSTOMER_ID, {
      document_type: 'E2E UI4 POD baseline',
      display_order: '12',
    });

    expect(body.display_order).toBe(12);
    expect(typeof body.display_order).toBe('number');
  });

  it('sends an item that is not mandatory as NOT mandatory', async () => {
    const customers = await moduleOfTheCustomers();

    const body = customers.podItemInsert(CUSTOMER_ID, {
      document_type: 'E2E UI4 POD baseline',
      mandatory: false,
      display_order: '0',
    });

    expect(body.mandatory).toBe(false);
  });

  it('sends an item that has NO mandatory value as MANDATORY', async () => {
    const customers = await moduleOfTheCustomers();

    // THE DEFAULT OF THE FORM - the control of the mandatory is CHECKED when
    // the form opens, so an item that comes without a value of the mandatory
    // is a MANDATORY item and never an optional one.
    const body = customers.podItemInsert(CUSTOMER_ID, {
      document_type: 'E2E UI4 POD baseline',
      display_order: '0',
    });

    expect(body.mandatory).toBe(true);
  });

  it('never sends the fields that belong to the server', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      document_type: 'E2E UI4 POD baseline',
      display_order: '0',
      id: '66666666-6666-4666-8666-000000000099',
      created_by: 'e2e0000-0000-4000-8000-000000000001',
      created_at: '2026-12-03T08:00:00.000Z',
    };

    const body = customers.podItemInsert(CUSTOMER_ID, values);

    expect(Object.keys(body)).not.toContain('id');
    expect(Object.keys(body)).not.toContain('created_by');
    expect(Object.keys(body)).not.toContain('created_at');
  });
});

// ---------------------------------------------------------------------------
// THE BODY OF THE UPDATE OF AN ITEM OF THE CHECKLIST
// ---------------------------------------------------------------------------

describe('podItemUpdate - the UPDATE of an item of the checklist', () => {
  it('sends only the fields that the reader touched', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: '0',
    };

    const body = customers.podItemUpdate(values, new Set(['document_type']));

    expect(body).toEqual({ document_type: 'E2E UI4 POD baseline' });
  });

  it('never sends the customer of the item', async () => {
    const customers = await moduleOfTheCustomers();

    const values = {
      customer_id: CUSTOMER_ID,
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: '0',
    };

    const body = customers.podItemUpdate(
      values,
      new Set(['customer_id', 'document_type', 'mandatory', 'display_order']),
    );

    expect(Object.keys(body)).not.toContain('customer_id');
  });

  it('sends the display order as a WHOLE NUMBER', async () => {
    const customers = await moduleOfTheCustomers();

    const values = { document_type: 'E2E UI4 POD baseline', display_order: '3' };

    const body = customers.podItemUpdate(values, new Set(['display_order']));

    expect(body.display_order).toBe(3);
    expect(typeof body.display_order).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// THE REFUSALS OF THE FORM
// ---------------------------------------------------------------------------

describe('the four refusals of the form of UI-4b', () => {
  it('names the name of the customer', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.CUSTOMER_NAME_REFUSAL).toBe('The name needs a letter or a digit.');
  });

  it('names the full name of the contact', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.CONTACT_NAME_REFUSAL).toBe('The full name may not be empty.');
  });

  it('names the document type of the item', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.DOCUMENT_TYPE_REFUSAL).toBe('The document type may not be empty.');
  });

  it('names the display order of the item', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.DISPLAY_ORDER_REFUSAL).toBe(
      'The display order is a whole number of 0 or more.',
    );
  });
});

describe('validateCustomer - the name of the customer', () => {
  it('refuses a name without a letter and without a digit', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validateCustomer({ name: '' })).toBe(customers.CUSTOMER_NAME_REFUSAL);
    expect(customers.validateCustomer({ name: '   ' })).toBe(customers.CUSTOMER_NAME_REFUSAL);
    expect(customers.validateCustomer({ name: '!!!' })).toBe(customers.CUSTOMER_NAME_REFUSAL);
  });

  it('accepts a name with a letter or with a digit', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validateCustomer({ name: 'E2E Test Customer' })).toBeNull();
    expect(customers.validateCustomer({ name: '12' })).toBeNull();
  });

  it('accepts a name with the letters and the digits of every alphabet', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validateCustomer({ name: 'Ünïcödé Ñ 9' })).toBeNull();
    expect(customers.validateCustomer({ name: '客户 12' })).toBeNull();
    expect(customers.validateCustomer({ name: 'Ω' })).toBeNull();
  });
});

describe('validateContact - the full name of the contact', () => {
  it('refuses a full name that is empty or that is only spaces', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validateContact({ full_name: '' })).toBe(customers.CONTACT_NAME_REFUSAL);
    expect(customers.validateContact({ full_name: '   ' })).toBe(customers.CONTACT_NAME_REFUSAL);
  });

  it('accepts a full name that has a letter', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validateContact({ full_name: 'E2E Test Contact' })).toBeNull();
  });

  it('refuses a primary that is not a boolean', async () => {
    const customers = await moduleOfTheCustomers();

    const refusal = customers.validateContact({
      full_name: 'E2E Test Contact',
      is_primary: 'yes',
    });

    expect(refusal).not.toBeNull();
    expect(typeof refusal).toBe('string');
  });
});

describe('validatePodItem - the document type and the display order of the item', () => {
  it('refuses a document type that is empty or that is only spaces', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validatePodItem({ document_type: '', display_order: '0' })).toBe(
      customers.DOCUMENT_TYPE_REFUSAL,
    );
    expect(customers.validatePodItem({ document_type: '   ', display_order: '0' })).toBe(
      customers.DOCUMENT_TYPE_REFUSAL,
    );
  });

  it('refuses a display order that is not a whole number of 0 or more', async () => {
    const customers = await moduleOfTheCustomers();

    for (const order of ['-1', '1.5', '', 'x', ' 1', '1 ']) {
      expect(
        customers.validatePodItem({ document_type: 'E2E UI4 POD baseline', display_order: order }),
        `the display order "${order}"`,
      ).toBe(customers.DISPLAY_ORDER_REFUSAL);
    }
  });

  it('accepts a display order of 0 and a display order of a whole number', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.validatePodItem({ document_type: 'E2E UI4 POD baseline', display_order: '0' })).toBeNull();
    expect(
      customers.validatePodItem({ document_type: 'E2E UI4 POD baseline', display_order: '12' }),
    ).toBeNull();
  });

  it('refuses a mandatory that is not a boolean', async () => {
    const customers = await moduleOfTheCustomers();

    const refusal = customers.validatePodItem({
      document_type: 'E2E UI4 POD baseline',
      mandatory: 'yes',
      display_order: '0',
    });

    expect(refusal).not.toBeNull();
    expect(typeof refusal).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// THE NEXT ORDER OF THE CHECKLIST
// ---------------------------------------------------------------------------

describe('nextDisplayOrder - the order of the next item of the checklist', () => {
  it('is 0 when the checklist is empty', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.nextDisplayOrder([])).toBe(0);
  });

  it('is the biggest order of the checklist and one more', async () => {
    const customers = await moduleOfTheCustomers();

    expect(customers.nextDisplayOrder([{ display_order: 0 }])).toBe(1);
    expect(
      customers.nextDisplayOrder([{ display_order: 0 }, { display_order: 2 }]),
    ).toBe(3);
    expect(
      customers.nextDisplayOrder([{ display_order: 3 }, { display_order: 1 }, { display_order: 2 }]),
    ).toBe(4);
  });

  it('does not renumber the items that are there', async () => {
    const customers = await moduleOfTheCustomers();

    const items = [{ display_order: 0 }, { display_order: 2 }];
    const before = JSON.stringify(items);

    customers.nextDisplayOrder(items);

    expect(JSON.stringify(items)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// THE READS AND THE WRITES OF src/api.ts
// ---------------------------------------------------------------------------

describe('fetchCustomerList - the list of the customers', () => {
  it('reads the customers in the order of the name and of the id', async () => {
    await api.fetchCustomerList();

    const chain = lastChainOf('customers');

    expect(chain?.operation).toBe('select');
    expect(chain?.orders).toEqual([
      { column: 'name', ascending: true },
      { column: 'id', ascending: true },
    ]);
  });

  it('reads the columns of the customer', async () => {
    await api.fetchCustomerList();

    expect(lastChainOf('customers')?.columns).toBe(CUSTOMER_COLUMNS);
  });

  it('is an ERROR and never an empty list when the read fails', async () => {
    fake.error = { message: 'the fake database is broken' };

    await expect(api.fetchCustomerList()).rejects.toThrow('the fake database is broken');
  });
});

describe('fetchCustomer - ONE customer', () => {
  it('reads the customer with its id', async () => {
    await api.fetchCustomer(CUSTOMER_ID);

    const chain = lastChainOf('customers');

    expect(chain?.filters).toEqual({ id: CUSTOMER_ID });
    expect(chain?.columns).toBe(CUSTOMER_COLUMNS);
  });
});

describe('fetchContacts - the contacts of ONE customer', () => {
  it('reads the contacts of that customer alone', async () => {
    await api.fetchContacts(CUSTOMER_ID);

    expect(lastChainOf('customer_contacts')?.filters).toEqual({ customer_id: CUSTOMER_ID });
  });

  it('reads the primary contact first, then the full name and the id', async () => {
    await api.fetchContacts(CUSTOMER_ID);

    expect(lastChainOf('customer_contacts')?.orders).toEqual([
      { column: 'is_primary', ascending: false },
      { column: 'full_name', ascending: true },
      { column: 'id', ascending: true },
    ]);
  });

  it('reads the columns of the contact', async () => {
    await api.fetchContacts(CUSTOMER_ID);

    expect(lastChainOf('customer_contacts')?.columns).toBe(CONTACT_COLUMNS);
  });
});

describe('fetchPodItems - the checklist of ONE customer', () => {
  it('reads the items of that customer alone', async () => {
    await api.fetchPodItems(CUSTOMER_ID);

    expect(lastChainOf('pod_checklist_items')?.filters).toEqual({ customer_id: CUSTOMER_ID });
  });

  it('reads the items in the order of the display order and of the id', async () => {
    await api.fetchPodItems(CUSTOMER_ID);

    expect(lastChainOf('pod_checklist_items')?.orders).toEqual([
      { column: 'display_order', ascending: true },
      { column: 'id', ascending: true },
    ]);
  });

  it('reads the columns of the item', async () => {
    await api.fetchPodItems(CUSTOMER_ID);

    expect(lastChainOf('pod_checklist_items')?.columns).toBe(POD_ITEM_COLUMNS);
  });
});

describe('the writes of the customers, of the contacts and of the checklist', () => {
  it('inserts a customer into the table of the customers', async () => {
    fake.rows = [{ id: CUSTOMER_ID, name: 'E2E Test Customer' }];

    const body = { name: 'E2E Test Customer' };

    const result = await api.insertCustomer(body);

    const chain = lastChainOf('customers');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(body);
    expect(chain?.columns).toBe(CUSTOMER_COLUMNS);
    expect(result.ok).toBe(true);
    expect(result.row?.id).toBe(CUSTOMER_ID);
  });

  it('updates a customer by its id', async () => {
    fake.rows = [{ id: CUSTOMER_ID, name: 'E2E Test Customer' }];

    const body = { name: 'E2E Test Customer' };

    await api.updateCustomer(CUSTOMER_ID, body);

    const chain = lastChainOf('customers');

    expect(chain?.operation).toBe('update');
    expect(chain?.filters).toEqual({ id: CUSTOMER_ID });
    expect(chain?.payload).toEqual(body);
  });

  it('inserts a contact into the table of the contacts', async () => {
    fake.rows = [{ id: CONTACT_ID, customer_id: CUSTOMER_ID, full_name: 'E2E Test Contact' }];

    const body = { customer_id: CUSTOMER_ID, full_name: 'E2E Test Contact' };

    const result = await api.insertContact(body);

    const chain = lastChainOf('customer_contacts');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(body);
    expect(chain?.columns).toBe(CONTACT_COLUMNS);
    expect(result.ok).toBe(true);
  });

  it('updates a contact by its id', async () => {
    fake.rows = [{ id: CONTACT_ID, customer_id: CUSTOMER_ID, full_name: 'E2E Test Contact' }];

    const body = { full_name: 'E2E Test Contact' };

    await api.updateContact(CONTACT_ID, body);

    const chain = lastChainOf('customer_contacts');

    expect(chain?.operation).toBe('update');
    expect(chain?.filters).toEqual({ id: CONTACT_ID });
    expect(chain?.payload).toEqual(body);
  });

  it('inserts an item into the table of the checklist', async () => {
    fake.rows = [{ id: POD_ITEM_ID, customer_id: CUSTOMER_ID, document_type: 'E2E UI4 POD baseline' }];

    const body = {
      customer_id: CUSTOMER_ID,
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: 0,
    };

    const result = await api.insertPodItem(body);

    const chain = lastChainOf('pod_checklist_items');

    expect(chain?.operation).toBe('insert');
    expect(chain?.payload).toEqual(body);
    expect(chain?.columns).toBe(POD_ITEM_COLUMNS);
    expect(result.ok).toBe(true);
  });

  it('updates an item of the checklist by its id', async () => {
    fake.rows = [{ id: POD_ITEM_ID, customer_id: CUSTOMER_ID, document_type: 'E2E UI4 POD baseline' }];

    const body = { document_type: 'E2E UI4 POD baseline' };

    await api.updatePodItem(POD_ITEM_ID, body);

    const chain = lastChainOf('pod_checklist_items');

    expect(chain?.operation).toBe('update');
    expect(chain?.filters).toEqual({ id: POD_ITEM_ID });
    expect(chain?.payload).toEqual(body);
  });

  it('writes ONCE - there is no retry', async () => {
    fake.rows = [{ id: CUSTOMER_ID, name: 'E2E Test Customer' }];

    await api.insertCustomer({ name: 'E2E Test Customer' });

    expect(chainsOf('customers')).toHaveLength(1);
  });
});

describe('the answers of the writes of UI-4b', () => {
  it('says exactly "No change was saved." when the write changed no row', async () => {
    fake.rows = [];

    const result = await api.insertCustomer({ name: 'E2E Test Customer' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('says exactly "No change was saved." when the update changed no row', async () => {
    fake.rows = [];

    const result = await api.updateCustomer(CUSTOMER_ID, { name: 'E2E Test Customer' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_CHANGE);
  });

  it('shows the refusal of a duplicate document type unchanged', async () => {
    fake.error = { message: DUPLICATE_DOCUMENT_TYPE };

    const result = await api.insertPodItem({
      customer_id: CUSTOMER_ID,
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: 0,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(DUPLICATE_DOCUMENT_TYPE);
  });

  it('shows the refusal of a duplicate display order unchanged', async () => {
    fake.error = { message: DUPLICATE_DISPLAY_ORDER };

    const result = await api.updatePodItem(POD_ITEM_ID, { display_order: 1 });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(DUPLICATE_DISPLAY_ORDER);
  });

  it('shows the refusal of a name without a letter unchanged', async () => {
    fake.error = {
      message: 'new row for relation "customers" violates check constraint "customers_name_visible_check"',
    };

    const result = await api.insertCustomer({ name: '   ' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(
      'new row for relation "customers" violates check constraint "customers_name_visible_check"',
    );
  });

  it('shows the refusal of a full name that is empty unchanged', async () => {
    fake.error = {
      message:
        'new row for relation "customer_contacts" violates check constraint "customer_contacts_full_name_check"',
    };

    const result = await api.insertContact({ customer_id: CUSTOMER_ID, full_name: '  ' });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(
      'new row for relation "customer_contacts" violates check constraint "customer_contacts_full_name_check"',
    );
  });

  it('shows the refusal of a negative display order unchanged', async () => {
    fake.error = {
      message:
        'new row for relation "pod_checklist_items" violates check constraint "pod_checklist_items_display_order_check"',
    };

    const result = await api.insertPodItem({
      customer_id: CUSTOMER_ID,
      document_type: 'E2E UI4 POD baseline',
      mandatory: true,
      display_order: -1,
    });

    expect(result.ok).toBe(false);
    expect(result.message).toBe(
      'new row for relation "pod_checklist_items" violates check constraint "pod_checklist_items_display_order_check"',
    );
  });
});

// ---------------------------------------------------------------------------
// THE GUARD OF THE TABLES OF UI-4b
//
// THE SCANS BELOW ARE GREEN AT THE HEAD OF THE BRANCH: they are the guard of
// what must NOT change - there is no delete of the three tables and the scan
// of the rounding of the money has no allow-list.
// ---------------------------------------------------------------------------

/** The tables of UI-4b - there is no delete of them at all. */
const TABLES_OF_UI4B = ['customers', 'customer_contacts', 'pod_checklist_items'];

/** The names that may not round a number in the sources of the interface. */
const BANNED: readonly string[] = [
  'toFixed(',
  'toPrecision(',
  'Math.round(',
  'Math.floor(',
  'Math.ceil(',
  'Math.trunc(',
  'parseFloat(',
  'Intl.NumberFormat(',
];

/**
 * The root of the sources of the interface.
 *
 * @returns the folder of the sources
 */
function srcRoot(): string {
  const candidates = [join(process.cwd(), 'src'), join(process.cwd(), 'web', 'src')];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new Error('the sources of the interface (web/src) were not found');
}

/**
 * Every file under a folder.
 *
 * @param folder the folder
 * @returns the paths of the files
 */
function filesOf(folder: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry);

    if (statSync(path).isDirectory()) {
      found.push(...filesOf(path));
      continue;
    }

    found.push(path);
  }

  return found;
}

/**
 * The code of a file - the comments are taken away.
 *
 * @param text the text of the file
 * @returns the code of the file
 */
function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('the guard of the tables of UI-4b', () => {
  it('has NO delete of the customers, of the contacts or of the checklist', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = codeOf(readFileSync(file, 'utf8'));
      const chains = text.matchAll(/\.from\(\s*['"`]([^'"`]+)['"`]\)/g);

      for (const chain of chains) {
        const after = text.slice((chain.index ?? 0) + chain[0].length);
        const next = after.search(/\.from\(/);
        const window = next === -1 ? after : after.slice(0, next);

        if (!window.includes('.delete(')) continue;
        if (!TABLES_OF_UI4B.includes(chain[1])) continue;

        offences.push(`${relative(root, file)} deletes a row of ${chain[1]}`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('has NO delete at all in the module of the database', () => {
    const api = codeOf(readFileSync(join(srcRoot(), 'api.ts'), 'utf8'));

    expect(api.includes('.delete(')).toBe(false);
    expect(api).not.toMatch(/\b(delete|remove)[A-Z]\w*/);
  });

  it('keeps the scan of the rounding of the money without an allow-list', () => {
    const scan = codeOf(
      readFileSync(join(process.cwd(), 'tests', 'no-js-rounding.test.ts'), 'utf8'),
    );

    expect(scan).not.toMatch(/ALLOW|EXCEPT|IGNORE/i);

    for (const banned of BANNED) {
      expect(readFileSync(join(process.cwd(), 'tests', 'no-js-rounding.test.ts'), 'utf8')).toContain(
        `'${banned}'`,
      );
    }
  });

  it('keeps the sources of the interface free of the rounding of a number', () => {
    const offences: string[] = [];
    const root = srcRoot();

    for (const file of filesOf(root)) {
      const text = readFileSync(file, 'utf8');

      for (const banned of BANNED) {
        if (text.includes(banned)) offences.push(`${relative(root, file)} carries "${banned}"`);
      }
    }

    expect(offences).toEqual([]);
  });
});
