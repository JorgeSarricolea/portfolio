-- Neon Postgres (free). Applied automatically on first provision.
-- Env on Vercel:
--   DATABASE_URL=postgresql://...
--   BRIEF_ADMIN_TOKEN=long-random-secret

create table if not exists public.lp_briefs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  business_name text,
  whatsapp text,
  contact_name text,
  city text,
  payload jsonb not null default '{}'::jsonb,
  source text not null default 'web',
  user_agent text,
  ip_hash text
);

create index if not exists lp_briefs_created_at_idx on public.lp_briefs (created_at desc);
create index if not exists lp_briefs_business_name_idx on public.lp_briefs (business_name);
