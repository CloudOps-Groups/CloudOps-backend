/**
 * Supabase Auth (GoTrue) client only — used to verify user JWTs.
 * All database table queries use Postgres.js via src/config/db.ts.
 */
import { createClient } from "@supabase/supabase-js";

import { env } from "./env";

export const supabase = createClient(
  env.supabaseUrl,
  env.supabaseServiceRoleKey,
);