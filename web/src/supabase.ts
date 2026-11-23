// ---------------------------------------------------------------------------
// src/supabase.ts - the client of the database.
//
// The client is created with the three PUBLIC values of the build and with
// nothing else: there is no service-role key under any name in this folder.
//
// The three values are read ONE BY ONE and the whole import.meta.env is NOT
// handed to the configuration: Vite inlines every VITE_ variable of the build
// environment into the bundle, so a variable that the interface does not
// read would still travel into the built site.  The refusal of the secrets
// (config.ts) runs AFTER the value has already shipped.
//
// The session is kept in the storage of the browser and is refreshed by
// itself, so that the user is not thrown out while he works.
// ---------------------------------------------------------------------------

import { createClient, type SupabaseClientOptions } from '@supabase/supabase-js';

import { readConfig } from './config';

/** The three public values of the build. */
export const config = readConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_SITE_URL: import.meta.env.VITE_SITE_URL,
});

/**
 * The options of the client of Supabase.
 *
 * THE FLOW OF PKCE - the flow that Supabase recommends.  The token of the
 * link of the password reset does not travel in the address of the browser:
 * the code of the link comes back and the SDK exchanges it for the session.
 * The code verifier lives in the browser that asked for the reset - a link
 * that is opened in another browser can therefore not be exchanged.
 *
 * THE SESSION - it is kept in the storage of the browser and it is refreshed
 * by itself, so that the user is not thrown out while he works.  The session
 * that comes back in the address is read (the recovery of the password).
 */
export const clientOptions: SupabaseClientOptions<'public'> = {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
};

/** The client of the database. */
export const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, clientOptions);
