import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { WorkspaceState } from '../src/domain/types.js';

export interface StoredAdminCredential {
  email: string;
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface StoredSchoolAdmin {
  id: string;
  schoolName: string;
  email: string;
  salt: string;
  hash: string;
  status: 'active' | 'suspended';
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  tokenVersion: number;
}

const DEFAULT_BUCKET = 'clasra-files';
const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || '').trim();
  // Prefer the new opaque API key (`sb_secret_...`), fall back to legacy `service_role` if provided.
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || DEFAULT_BUCKET).trim() || DEFAULT_BUCKET;
  return { url, secretKey, bucket };
}

export function isSupabaseConfigured(): boolean {
  const { url, secretKey } = getSupabaseEnv();
  return Boolean(url && secretKey);
}

export function getSupabaseClient(): SupabaseClient | null {
  const { url, secretKey } = getSupabaseEnv();
  if (!url || !secretKey) return null;
  const sig = `${url}|${secretKey.slice(0, 12)}|${secretKey.length}`;
  if (cachedClient && cachedSignature === sig) return cachedClient;
  cachedClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedSignature = sig;
  return cachedClient;
}

export function getSupabaseStorageBucket(): string {
  return getSupabaseEnv().bucket;
}

function mapSchoolRow(row: Record<string, unknown>): StoredSchoolAdmin {
  return {
    id: String(row.id),
    schoolName: String(row.school_name),
    email: String(row.email).toLowerCase(),
    salt: String(row.password_salt),
    hash: String(row.password_hash),
    status: row.status === 'suspended' ? 'suspended' : 'active',
    isDemo: Boolean(row.is_demo),
    tokenVersion: Number(row.token_version || 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function dbGetSuperAdmin(): Promise<StoredAdminCredential | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('clasra_super_admin')
    .select('email, password_salt, password_hash, claimed_at')
    .eq('id', 'primary')
    .maybeSingle();
  if (error) throw new Error(`Supabase super admin lookup failed: ${error.message}`);
  if (!data) return null;
  return {
    email: String(data.email).toLowerCase(),
    salt: String(data.password_salt),
    hash: String(data.password_hash),
    claimedAt: String(data.claimed_at),
  };
}

export async function dbSaveSuperAdmin(cred: StoredAdminCredential): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured.');
  const { error } = await sb.from('clasra_super_admin').upsert(
    {
      id: 'primary',
      email: cred.email.toLowerCase(),
      password_salt: cred.salt,
      password_hash: cred.hash,
      claimed_at: cred.claimedAt,
    },
    { onConflict: 'id' }
  );
  if (error) throw new Error(`Supabase super admin save failed: ${error.message}`);
}

export async function dbListSchoolAdmins(): Promise<StoredSchoolAdmin[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb
    .from('clasra_school_admins')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Supabase school list failed: ${error.message}`);
  return (data || []).map((row) => mapSchoolRow(row as Record<string, unknown>));
}

export async function dbGetSchoolAdminByEmail(email: string): Promise<StoredSchoolAdmin | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('clasra_school_admins')
    .select('*')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle();
  if (error) throw new Error(`Supabase school lookup failed: ${error.message}`);
  return data ? mapSchoolRow(data as Record<string, unknown>) : null;
}

export async function dbGetSchoolAdminById(id: string): Promise<StoredSchoolAdmin | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('clasra_school_admins')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Supabase school lookup failed: ${error.message}`);
  return data ? mapSchoolRow(data as Record<string, unknown>) : null;
}

export async function dbCreateSchoolAdmin(record: StoredSchoolAdmin): Promise<StoredSchoolAdmin> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured.');
  const { data, error } = await sb
    .from('clasra_school_admins')
    .insert({
      id: record.id,
      school_name: record.schoolName,
      email: record.email.toLowerCase(),
      password_salt: record.salt,
      password_hash: record.hash,
      status: record.status,
      is_demo: Boolean(record.isDemo),
      token_version: record.tokenVersion,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    })
    .select('*')
    .single();
  if (error) throw new Error(`Supabase create school failed: ${error.message}`);
  return mapSchoolRow(data as Record<string, unknown>);
}

export async function dbUpdateSchoolAdmin(
  id: string,
  patch: Partial<{
    passwordSalt: string;
    passwordHash: string;
    status: 'active' | 'suspended';
    tokenVersion: number;
    updatedAt: string;
  }>
): Promise<StoredSchoolAdmin | null> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured.');
  const updates: Record<string, unknown> = {
    updated_at: patch.updatedAt || new Date().toISOString(),
  };
  if (patch.passwordSalt !== undefined) updates.password_salt = patch.passwordSalt;
  if (patch.passwordHash !== undefined) updates.password_hash = patch.passwordHash;
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.tokenVersion !== undefined) updates.token_version = patch.tokenVersion;

  const { data, error } = await sb
    .from('clasra_school_admins')
    .update(updates)
    .eq('id', id)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Supabase update school failed: ${error.message}`);
  return data ? mapSchoolRow(data as Record<string, unknown>) : null;
}

export async function dbDeleteSchoolAdmin(id: string): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured.');
  const { data, error } = await sb
    .from('clasra_school_admins')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throw new Error(`Supabase delete school failed: ${error.message}`);
  // Clean up associated workspace + portal index best-effort
  await sb.from('clasra_workspaces').delete().eq('workspace_key', id);
  await sb.from('clasra_public_portal_index').delete().eq('school_id', id);
  return Boolean(data && data.length > 0);
}

export async function dbGetWorkspace(workspaceKey: string): Promise<WorkspaceState | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('clasra_workspaces')
    .select('payload')
    .eq('workspace_key', workspaceKey)
    .maybeSingle();
  if (error) throw new Error(`Supabase workspace read failed: ${error.message}`);
  return (data?.payload as WorkspaceState) || null;
}

export async function dbSaveWorkspace(
  workspaceKey: string,
  workspace: WorkspaceState
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured.');
  const now = new Date().toISOString();
  const { error } = await sb.from('clasra_workspaces').upsert(
    {
      workspace_key: workspaceKey,
      school_id: workspace.school.id,
      payload: workspace,
      updated_at: now,
    },
    { onConflict: 'workspace_key' }
  );
  if (error) throw new Error(`Supabase workspace save failed: ${error.message}`);
}

export async function dbSyncPublicPortalWorkspace(
  workspaceKey: string,
  workspace: WorkspaceState
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const now = new Date().toISOString();
  const { error } = await sb.from('clasra_public_portal_index').upsert(
    {
      school_id: workspace.school.id,
      workspace_key: workspaceKey,
      school_name: workspace.school.name,
      school_code: workspace.school.code,
      payload: workspace,
      updated_at: now,
    },
    { onConflict: 'school_id' }
  );
  if (error) {
    console.warn('Public portal index sync warning:', error.message);
  }
}

export async function dbListPublicPortalWorkspaces(): Promise<WorkspaceState[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb
    .from('clasra_public_portal_index')
    .select('payload')
    .limit(200);
  if (error) {
    console.warn('Public portal index query warning:', error.message);
    return [];
  }
  return (data || [])
    .map((row) => row.payload as WorkspaceState)
    .filter((ws) => Boolean(ws && ws.school?.id));
}

export async function dbIsTokenRevoked(jti: string): Promise<boolean> {
  const sb = getSupabaseClient();
  if (!sb) return false;
  const { data, error } = await sb
    .from('clasra_revoked_tokens')
    .select('jti')
    .eq('jti', jti)
    .maybeSingle();
  if (error) return false;
  return Boolean(data);
}

export async function dbRevokeToken(jti: string, expiresAtMs: number): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('clasra_revoked_tokens').upsert(
    {
      jti,
      expires_at: new Date(expiresAtMs).toISOString(),
    },
    { onConflict: 'jti' }
  );
}

function sanitizeSegment(raw: string, fallback: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').slice(0, 80);
  return clean && clean !== '.' ? clean : fallback;
}

export async function uploadFileToSupabaseStorage(params: {
  schoolId: string;
  folder: 'score-sheets' | 'logos' | 'pdfs' | 'exports';
  fileName: string;
  contentType: string;
  bytes: Buffer;
}): Promise<{ path: string; signedUrl: string | null; bucket: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Supabase Storage is not configured.');
  }
  if (!ALLOWED_UPLOAD_MIMES.has(params.contentType)) {
    throw new Error('Unsupported file type. Allowed: JPEG, PNG, WebP, PDF.');
  }
  if (params.bytes.byteLength === 0 || params.bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error('File must be between 1 byte and 10 MB.');
  }

  const bucket = getSupabaseStorageBucket();
  const safeSchoolId = sanitizeSegment(params.schoolId, 'school');
  const safeName = sanitizeSegment(params.fileName, `upload-${Date.now()}`);
  const objectPath = `${safeSchoolId}/${params.folder}/${Date.now()}-${safeName}`;

  const { error } = await sb.storage.from(bucket).upload(objectPath, params.bytes, {
    contentType: params.contentType,
    upsert: false,
  });
  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  const { data: signed } = await sb.storage.from(bucket).createSignedUrl(objectPath, 3600);
  return {
    path: objectPath,
    signedUrl: signed?.signedUrl || null,
    bucket,
  };
}

export async function createSignedStorageUrl(
  objectPath: string,
  expiresInSeconds = 3600
): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Supabase Storage is not configured.');
  }
  const bucket = getSupabaseStorageBucket();
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(objectPath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Could not generate download link.');
  }
  return data.signedUrl;
}
