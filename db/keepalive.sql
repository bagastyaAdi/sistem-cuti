-- Keep-alive: fungsi ringan yang dipanggil cron harian (api/keepalive.js via Vercel Cron)
-- supaya project Supabase free tidak di-pause karena 7 hari tanpa aktivitas.
-- Jalankan sekali di SQL Editor.
create or replace function public.ping()
returns timestamptz
language sql
stable
as $$ select now() $$;

grant execute on function public.ping() to anon, authenticated;
