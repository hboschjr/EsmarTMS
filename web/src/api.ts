// ---------------------------------------------------------------------------
// src/api.ts - the questions that the interface asks the database.
//
// Every question asks for the columns that the screen shows and for nothing
// else.  The role of the user is NEVER read from Auth: it comes from the one
// row of public.app_users that belongs to the caller.
//
// The database is the guard of the data (RLS): the interface only asks.
// ---------------------------------------------------------------------------

import { supabase } from './supabase';
import type { Profile } from './roles';

/** A row of the list of the loads. */
export interface LoadRow {
  id: string;
  loadcon: string | null;
  kind: string | null;
  status: string | null;
  notes: string | null;
  /**
   * The value of the load - as TEXT.
   *
   * The column is read as `load_value_zar::text` so that the EXACT decimal
   * of the database arrives: the amount is rounded by the database (the
   * function private.round_zar) and the browser never touches the digits of
   * an amount.
   */
  load_value_zar: string | null;
}

/** A row of the legs of a load. */
export interface LegRow {
  id: string;
  load_id: string;
  seq: number | null;
  status: string | null;
  delivery_date: string | null;
  vehicle_id: string | null;
}

/**
 * Reads the row of app_users of the caller - the role and the flag only.
 *
 * @param userId the id of the caller
 * @returns the row, or null when there is none
 */
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('app_users')
    .select('role, active')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;

  return (data as Profile | null) ?? null;
}

/**
 * Reads the loads.
 *
 * @returns the loads, the newest first
 */
export async function fetchLoads(): Promise<LoadRow[]> {
  const { data, error } = await supabase
    .from('loads')
    .select('id, loadcon, kind, status, notes, load_value_zar::text')
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data as LoadRow[] | null) ?? [];
}

/**
 * Reads one load.
 *
 * @param loadId the id of the load
 * @returns the load, or null when it may not be read
 */
export async function fetchLoad(loadId: string): Promise<LoadRow | null> {
  const { data, error } = await supabase
    .from('loads')
    .select('id, loadcon, kind, status, notes, load_value_zar::text')
    .eq('id', loadId)
    .maybeSingle();

  if (error) throw error;

  return (data as LoadRow | null) ?? null;
}

/**
 * Reads the legs of a load.
 *
 * @param loadId the id of the load
 * @returns the legs, in their order
 */
export async function fetchLegs(loadId: string): Promise<LegRow[]> {
  const { data, error } = await supabase
    .from('legs')
    .select('id, load_id, seq, status, delivery_date, vehicle_id')
    .eq('load_id', loadId)
    .order('seq', { ascending: true });

  if (error) throw error;

  return (data as LegRow[] | null) ?? [];
}

/**
 * Reads the registrations of the trucks of the legs - when the role of the
 * caller may read them.  A truck that may not be read has no registration.
 *
 * @param vehicleIds the ids of the trucks
 * @returns the registration of every truck that could be read
 */
export async function fetchRegistrations(vehicleIds: string[]): Promise<Map<string, string>> {
  const ids = vehicleIds.filter((id) => typeof id === 'string' && id !== '');

  if (ids.length === 0) return new Map();

  const { data, error } = await supabase
    .from('transporter_vehicles')
    .select('id, registration')
    .in('id', ids);

  if (error) return new Map();

  const registrations = new Map<string, string>();

  for (const row of (data as { id: string; registration: string | null }[] | null) ?? []) {
    if (row && typeof row.registration === 'string') registrations.set(row.id, row.registration);
  }

  return registrations;
}
