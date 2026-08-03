/* ==========================================================================
   XO ARENA — runtime configuration
   Leave both fields empty and the app runs exactly as before: offline, with
   the simulated opponent. Fill them in and it plays online for real.

   The anon key is meant to be public — it identifies the project, it does not
   grant access. Every table has row level security and every write goes
   through a SECURITY DEFINER function, so committing this file is safe.
   Get both values from Supabase → Project Settings → API.
   ========================================================================== */

window.XO_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: ''
};
