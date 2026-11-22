// ---------------------------------------------------------------------------
// src/supabase.ts - the client of the database.
//
// The client is created with the three PUBLIC values of the build and with
// nothing else: there is no service-role key under any name in this folder.
//
// The session is kept in the storage of the browser and is refreshed by
// itself, so that the user is not thrown out while he works.
// ---------------------------------------------------------------------------

import { createClient } from '@supabase/supabase-js';

import { readConfig } from './config';

/** The three public values of the build. */
export const config = readConfig(import.meta.env as unknown as Record<string, string | undefined>);

/** The client of the database. */
export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
