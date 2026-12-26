-- Clasra Supabase Schema & Private Storage Setup
-- Run this once in your Supabase Dashboard > SQL Editor.
-- Safe to re-run (idempotent).
--
-- Security model:
-- All tables have Row Level Security (RLS) enabled with NO public anon/authenticated policies.
-- Only your backend (server.ts / Vercel /api/*) accesses these tables using your new
-- server-side Secret API Key (`SUPABASE_SECRET_KEY`, starting with `sb_secret_...`).

create table if not exists public.clasra_super_admin (
  id text primary key default 'primary',
  email text not null,
  password_salt text not null,
  password_hash text not null,
  claimed_at timestamptz not null default now()
);

create table if not exists public.clasra_school_admins (
  id text primary key,
  school_name text not null,
  email text not null unique,
  password_salt text not null,
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  is_demo boolean not null default false,
  token_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_clasra_school_admins_email
  on public.clasra_school_admins (lower(email));

create table if not exists public.clasra_workspaces (
  workspace_key text primary key,
  school_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_clasra_workspaces_school_id
  on public.clasra_workspaces (school_id);

-- Fast denormalized index for unauthenticated /verify and parent PIN lookups across cold starts
create table if not exists public.clasra_public_portal_index (
  school_id text primary key,
  workspace_key text not null,
  school_name text not null,
  school_code text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.clasra_revoked_tokens (
  jti text primary key,
  expires_at timestamptz not null
);

create index if not exists idx_clasra_revoked_tokens_exp
  on public.clasra_revoked_tokens (expires_at);

-- Lock down all tables from direct browser/anon access
alter table public.clasra_super_admin enable row level security;
alter table public.clasra_school_admins enable row level security;
alter table public.clasra_workspaces enable row level security;
alter table public.clasra_public_portal_index enable row level security;
alter table public.clasra_revoked_tokens enable row level security;

-- Private Storage bucket for scanned score sheets, school logos, and exported PDFs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clasra-files',
  'clasra-files',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;
