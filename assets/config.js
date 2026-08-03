/* ==========================================================================
   XO ARENA — runtime configuration
   Leave both fields empty and the app runs exactly as before: offline, with
   the simulated opponent. Fill them in and it plays online for real.

   The key below is meant to be public — it identifies the project, it does
   not grant access. Every table has row level security and every write goes
   through a SECURITY DEFINER function, so committing this file is safe.

   Supabase → Connect, or Project Settings → API (URL) and API Keys (key).
   Either the newer `sb_publishable_…` key or the legacy `anon public` key
   works. Never put `service_role` / `sb_secret_…` here — those bypass RLS.
   ========================================================================== */

window.XO_CONFIG = {
  supabaseUrl: 'https://bpgxszvhwmjdjyussvfa.supabase.co',
  supabaseAnonKey: 'sb_publishable_O0pHp9MxWgDuEAbOUOOpBw_EJmd00TB'
};
