import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// tests/ui6-upload-path.test.ts - THE UPLOAD THAT WENT TO ANOTHER PATH.
//
// THE SHOULD-FIX OF DENNIS FOR PR #18 (comment 7423481561 on PR #18)
//   uploadComplianceObject (api.ts:2413) sends the upload of the file of a
//   document to the path of the row and it reads ONLY the error of the
//   answer:
//
//     const { error } = await supabase.storage.from(BUCKET).upload(path, file, options);
//     if (error === null) return null;
//     return messageFor(error, 1);
//
//   The answer of Storage carries the path of the object that was stored:
//     { data: { id, path, fullPath }, error: null }
//   and the client THROWS IT AWAY.  A storage that answers 200 with a path
//   that is NOT the path of the row is a success that is not the success of
//   this document: the file of the document is NOT there, the row says
//   'File available' and the reader believes that the file is there.
//
// THE CONTRACT OF THE FIX
//   The upload of the file of a document is a success ONLY when Storage
//   answers without a refusal AND with the path of the object of the row.
//   Every other answer is a refusal, and the refusal is the words of the
//   reader - never a silence.
//
// THE FAKE
//   There is NO network, NO project of Supabase and NO secret in this file:
//   the client of the storage is a fake that answers with the answer of the
//   test.
// ---------------------------------------------------------------------------

/**
 * The fake of the storage - the answer of the test and the record of the
 * uploads that the interface made.
 */
const fake = vi.hoisted(() => ({
  /** Every upload that the interface sent - the bucket, the path and the options. */
  uploads: [] as { bucket: string; path: string; options: unknown }[],
  /** The answer of the next upload - the data and the error. */
  data: null as { id: string; path: string; fullPath: string } | null,
  /** The error of the next upload - null when the upload is a success. */
  error: null as { message: string } | null,
}));

vi.mock('../src/supabase', () => ({
  supabase: {
    storage: {
      from(bucket: string) {
        return {
          upload(path: string, _file: File, options: unknown) {
            fake.uploads.push({ bucket, path, options });

            return Promise.resolve({ data: fake.data, error: fake.error });
          },
        };
      },
    },
  },
  config: {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'public-anon-test',
    siteUrl: 'http://localhost:4173',
  },
}));

const api = await import('../src/api');

/** The bucket of the documents - it is private and it is fixed. */
const BUCKET = 'onboarding-documents';

/** The id of the transporter of the test - it is synthetic and it says so. */
const TRANSPORTER_ID = '66666666-6666-4666-8666-000000000006';

/** The id of the document of the test - it is synthetic and it says so. */
const DOCUMENT_ID = '99999999-9999-4999-8999-000000000011';

/** The path of the object of the row - the path of the document. */
const PATH = `transporters/${TRANSPORTER_ID}/compliance/${DOCUMENT_ID}`;

/** The path of ANOTHER object - the path of a document that is not this one. */
const OTHER_PATH = `transporters/${TRANSPORTER_ID}/compliance/00000000-0000-4000-8000-0000000000ff`;

/**
 * The file of the test - a handful of bytes and the magic number of its type.
 *
 * @returns the file
 */
function aPdfOfTheTest(): File {
  return new File(['%PDF-1.4\n% e2e ui6 upload path\n%%EOF\n'], 'e2e-ui6-upload-path.pdf', {
    type: 'application/pdf',
  });
}

/** The options of the upload of the file - the upload never overwrites. */
const OPTIONS = { contentType: 'application/pdf', upsert: false } as const;

beforeEach(() => {
  fake.uploads = [];
  fake.data = null;
  fake.error = null;
});

describe('the upload of the file of a document', () => {
  it('is NOT a success when Storage answers with a path that is NOT the path of the row', async () => {
    // THE STORAGE ANSWERS A SUCCESS - and the object is under ANOTHER path.
    fake.data = {
      id: '11111111-1111-4111-8111-111111111111',
      path: OTHER_PATH,
      fullPath: `${BUCKET}/${OTHER_PATH}`,
    };
    fake.error = null;

    const refusal = await api.uploadComplianceObject(PATH, aPdfOfTheTest(), OPTIONS);

    // THE UPLOAD WENT TO THE PATH OF THE ROW - the question of the interface
    // was the right one.
    expect(fake.uploads).toHaveLength(1);
    expect(fake.uploads[0].bucket).toBe(BUCKET);
    expect(fake.uploads[0].path).toBe(PATH);

    // AND THE ANSWER IS NOT A SUCCESS OF THIS DOCUMENT.
    // RED today: the path of the answer is thrown away and the upload of a
    // file that went to another path is reported as a success.
    expect(
      refusal,
      'the upload of a file that was stored under ANOTHER path is reported as a success',
    ).not.toBeNull();

    expect(typeof refusal).toBe('string');
    expect(refusal).not.toBe('');
  });

  it('is a success when Storage answers with the path of the row', async () => {
    // THE STORAGE ANSWERS A SUCCESS - and the object is under the path of
    // the row.
    fake.data = {
      id: '11111111-1111-4111-8111-111111111111',
      path: PATH,
      fullPath: `${BUCKET}/${PATH}`,
    };
    fake.error = null;

    const refusal = await api.uploadComplianceObject(PATH, aPdfOfTheTest(), OPTIONS);

    expect(fake.uploads).toHaveLength(1);
    expect(refusal, 'the upload of the file of the path of the row is a success').toBeNull();
  });

  it('is a refusal when Storage refuses the upload', async () => {
    // THE STORAGE REFUSES - the words of the server are the refusal.
    fake.data = null;
    fake.error = { message: 'The resource already exists' };

    const refusal = await api.uploadComplianceObject(PATH, aPdfOfTheTest(), OPTIONS);

    expect(refusal).toBe('The resource already exists');
  });
});
