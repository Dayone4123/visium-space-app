import { Invite, InviteStatus, OrgRole, Organization, User } from '../types';
import { supabase } from './supabase';
import { mapProfileToUser } from './dataService';

const INVITE_LIST_COLUMNS = 'id, organization_id, email, role, permissions, status, expires_at, created_at';

export const generateInviteToken = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

export const hashInviteToken = async (rawToken: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const inviteAcceptUrl = (rawToken: string): string => {
  const origin = window.location.origin;
  return `${origin}/#/accept-invite/${rawToken}`;
};

export type IssuedInvite = {
  invite: Invite;
  inviteUrl: string;
  eventId: string;
};

const mapInvite = (row: any): Invite => ({
  id: row.id,
  organizationId: row.organization_id,
  email: row.email,
  role: row.role as OrgRole,
  permissions: Array.isArray(row.permissions) ? row.permissions : [],
  status: row.status as InviteStatus,
  expiresAt: row.expires_at,
  createdAt: row.created_at,
});

const mapOrganization = (row: any): Organization => ({
  id: row.id,
  name: row.name,
  inn: row.inn,
  legalAddress: row.legal_address,
  bankDetails: row.bank_details || {},
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletionRequestedAt: row.deletion_requested_at ?? null,
  deletionScheduledAt: row.deletion_scheduled_at ?? null,
  deletionRequestedBy: row.deletion_requested_by ?? null,
});

const NOTIFY_EVENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const asNotifyEventId = (value: unknown): string | null => {
  const raw = String(value || '').trim();
  return NOTIFY_EVENT_ID_RE.test(raw) ? raw : null;
};

const directorIdByOrg = new Map<string, Promise<string | null>>();

export const fetchOrganizationDirectorId = (organizationId: string): Promise<string | null> => {
  const existing = directorIdByOrg.get(organizationId);
  if (existing) return existing;
  const pending = (async () => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('org_role', OrgRole.ORG_DIRECTOR)
        .maybeSingle();
      if (error) {
        directorIdByOrg.delete(organizationId);
        console.warn('org director lookup', error.message);
        return null;
      }
      return data?.id || null;
    } catch (err) {
      directorIdByOrg.delete(organizationId);
      console.warn('org director lookup', err);
      return null;
    }
  })();
  directorIdByOrg.set(organizationId, pending);
  return pending;
};

export const fetchMyOrganization = async (organizationId: string): Promise<Organization | null> => {
  const { data, error } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw error;
  return data ? mapOrganization(data) : null;
};

export const fetchOrganizationMembers = async (organizationId: string): Promise<User[]> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('organization_id', organizationId)
    .order('name', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapProfileToUser);
};

export const fetchPendingInvites = async (organizationId: string): Promise<Invite[]> => {
  const { data, error } = await supabase
    .from('invites')
    .select(INVITE_LIST_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('status', InviteStatus.PENDING)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => mapInvite(row));
};

export const createOrganization = async (input: {
  name: string;
  inn?: string;
  legalAddress?: string;
}): Promise<string> => {
  const { data, error } = await supabase.rpc('create_organization', {
    p_name: input.name.trim(),
    p_inn: input.inn?.trim() || null,
    p_legal_address: input.legalAddress?.trim() || null,
    p_bank_details: {},
  });
  if (error) throw error;
  return data as string;
};

const mapIssuedInvite = (row: any, rawToken: string): IssuedInvite => {
  if (!row?.id || !row?.event_id) {
    throw new Error('Не удалось создать приглашение');
  }
  return {
    invite: mapInvite(row),
    inviteUrl: inviteAcceptUrl(rawToken),
    eventId: String(row.event_id),
  };
};

export const sendInvite = async (input: {
  organizationId: string;
  email: string;
  role: OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE;
  permissions: string[];
}): Promise<IssuedInvite> => {
  const rawToken = generateInviteToken();
  const tokenHash = await hashInviteToken(rawToken);
  const { data, error } = await supabase.rpc('send_organization_invite', {
    p_organization_id: input.organizationId,
    p_email: input.email.trim().toLowerCase(),
    p_role: input.role,
    p_permissions: input.permissions,
    p_token_hash: tokenHash,
  });
  if (error) throw error;
  return mapIssuedInvite(Array.isArray(data) ? data[0] : data, rawToken);
};

export const revokeInvite = async (inviteId: string): Promise<void> => {
  const { error } = await supabase.from('invites').delete().eq('id', inviteId);
  if (error) throw error;
};

export const resendInvite = async (invite: Invite): Promise<IssuedInvite> => {
  const rawToken = generateInviteToken();
  const tokenHash = await hashInviteToken(rawToken);
  const { data, error } = await supabase.rpc('resend_organization_invite', {
    p_invite_id: invite.id,
    p_token_hash: tokenHash,
  });
  if (error) throw error;
  return mapIssuedInvite(Array.isArray(data) ? data[0] : data, rawToken);
};

export interface InvitePreview {
  email: string | null;
  role: OrgRole | null;
  organizationName: string | null;
  expiresAt: string;
  status: InviteStatus;
}

export const previewInvite = async (token: string): Promise<InvitePreview | null> => {
  const { data, error } = await supabase.rpc('preview_invite', { p_token: token });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    email: row.email,
    role: row.role as OrgRole,
    organizationName: row.organization_name,
    expiresAt: row.expires_at,
    status: row.status as InviteStatus,
  };
};

export const acceptInvite = async (token: string): Promise<string> => {
  const { data, error } = await supabase.rpc('accept_invite', { p_token: token });
  if (error) throw error;
  return data as string;
};

export const refreshCurrentProfile = async (userId: string): Promise<User | null> => {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data ? mapProfileToUser(data) : null;
};

export const requestOrganizationDeletion = async (): Promise<{
  scheduledAt: string | null;
  notificationEventId: string | null;
}> => {
  const { data, error } = await supabase.rpc('request_organization_deletion');
  if (error) throw error;
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
    notificationEventId: asNotifyEventId(row.notification_event_id),
  };
};

export const cancelOrganizationDeletion = async (): Promise<{
  cancelled: boolean;
  notificationEventId: string | null;
}> => {
  const { data, error } = await supabase.rpc('cancel_organization_deletion');
  if (error) throw error;
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    cancelled: row.cancelled === true,
    notificationEventId: asNotifyEventId(row.notification_event_id),
  };
};

export const finalizeOrganizationDeletion = async (): Promise<{
  deleted: boolean;
  notificationEventId: string | null;
}> => {
  const { data, error } = await supabase.rpc('finalize_organization_deletion');
  if (error) throw error;
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    deleted: row.deleted === true,
    notificationEventId: asNotifyEventId(row.notification_event_id),
  };
};
