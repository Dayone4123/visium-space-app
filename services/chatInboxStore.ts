import { useSyncExternalStore } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type ChatInboxState = {
  unreadByProject: Record<string, number>;
  lastByProject: Record<string, { text: string; date: string }>;
};

type InboxInsertRow = {
  id: string;
  project_id: string;
  sender_id?: string;
  text?: string | null;
  attachment_url?: string | null;
  created_at?: string;
};

const EMPTY: ChatInboxState = { unreadByProject: {}, lastByProject: {} };

let state: ChatInboxState = EMPTY;
const listeners = new Set<() => void>();
const seenMessageIds = new Set<string>();
let queuedInserts: InboxInsertRow[] = [];
let hydrated = false;

let workspaceFocusId: string | null = null;
let messengerFocusId: string | null = null;
let inboxUserId: string | null = null;
let channel: RealtimeChannel | null = null;

const emit = () => {
  listeners.forEach((listener) => listener());
};

const isFocused = (projectId: string) =>
  workspaceFocusId === projectId || messengerFocusId === projectId;

export const getChatInbox = () => state;

export const subscribeChatInbox = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useChatInbox = () =>
  useSyncExternalStore(subscribeChatInbox, getChatInbox, getChatInbox);

export const setInboxWorkspaceFocus = (projectId: string | null) => {
  workspaceFocusId = projectId;
};

export const setInboxMessengerFocus = (projectId: string | null) => {
  messengerFocusId = projectId;
};

const rememberMessageId = (id: string) => {
  if (seenMessageIds.has(id)) return false;
  seenMessageIds.add(id);
  if (seenMessageIds.size > 300) {
    const oldest = seenMessageIds.values().next().value;
    if (oldest) seenMessageIds.delete(oldest);
  }
  return true;
};

const previewFromRow = (row: { text?: string | null; attachment_url?: string | null }) => {
  const text = (row.text || '').trim();
  if (text) return text;
  if (row.attachment_url) return 'Фото';
  return 'Новое сообщение';
};

const isNotNewerThan = (createdAt: string | undefined, lastDate: string | undefined) => {
  if (!createdAt || !lastDate) return false;
  return new Date(createdAt).getTime() <= new Date(lastDate).getTime();
};

const commitInsert = (row: InboxInsertRow, currentUserId: string) => {
  const projectId = row.project_id;
  const preview = previewFromRow(row);
  const date = row.created_at || new Date().toISOString();
  const fromSelf = row.sender_id === currentUserId;
  const last = state.lastByProject[projectId];
  const alreadyCounted = isNotNewerThan(date, last?.date);
  const bump = !fromSelf && !isFocused(projectId) && !alreadyCounted;
  const currentUnread = state.unreadByProject[projectId] || 0;
  const lastNewer = !last || new Date(date).getTime() >= new Date(last.date).getTime();

  state = {
    lastByProject: lastNewer
      ? { ...state.lastByProject, [projectId]: { text: preview, date } }
      : state.lastByProject,
    unreadByProject: {
      ...state.unreadByProject,
      [projectId]: bump ? currentUnread + 1 : currentUnread,
    },
  };
  emit();
};

export const beginInboxSeed = () => {
  hydrated = false;
};

export const seedChatInbox = (
  rows: Array<{
    projectId: string;
    unreadCount: number;
    lastMessage?: string;
    lastMessageDate?: string;
  }>
) => {
  const unreadByProject: Record<string, number> = {};
  const lastByProject: Record<string, { text: string; date: string }> = {};
  for (const row of rows) {
    if (!row.projectId || row.projectId.startsWith('support-')) continue;
    unreadByProject[row.projectId] = row.unreadCount || 0;
    if (row.lastMessage && row.lastMessageDate) {
      lastByProject[row.projectId] = { text: row.lastMessage, date: row.lastMessageDate };
    }
  }
  hydrated = true;
  const replay = queuedInserts;
  queuedInserts = [];
  state = { unreadByProject, lastByProject };
  emit();
  const userId = inboxUserId;
  if (!userId) return;
  replay.forEach((row) => commitInsert(row, userId));
};

export const clearChatInboxUnread = (projectId: string) => {
  if (!projectId || !state.unreadByProject[projectId]) return;
  state = {
    ...state,
    unreadByProject: { ...state.unreadByProject, [projectId]: 0 },
  };
  emit();
};

export const applyInboxInsert = (
  row: {
    id?: string;
    project_id?: string;
    sender_id?: string;
    text?: string | null;
    attachment_url?: string | null;
    created_at?: string;
  },
  currentUserId: string
) => {
  const projectId = row.project_id;
  const messageId = row.id;
  if (!projectId || !messageId) return;
  if (!rememberMessageId(messageId)) return;

  const next: InboxInsertRow = {
    id: messageId,
    project_id: projectId,
    sender_id: row.sender_id,
    text: row.text,
    attachment_url: row.attachment_url,
    created_at: row.created_at,
  };

  if (!hydrated) {
    queuedInserts.push(next);
    return;
  }

  commitInsert(next, currentUserId);
};

export const startDesignerInbox = (userId: string) => {
  if (channel && inboxUserId === userId) {
    return () => {
      if (inboxUserId === userId) stopDesignerInbox();
    };
  }

  stopDesignerInbox();
  inboxUserId = userId;
  channel = supabase
    .channel(`designer-inbox:${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => {
        applyInboxInsert(payload.new as InboxInsertRow, userId);
      }
    )
    .subscribe();

  return () => {
    if (inboxUserId === userId) stopDesignerInbox();
  };
};

export const stopDesignerInbox = () => {
  if (channel) {
    supabase.removeChannel(channel);
    channel = null;
  }
  inboxUserId = null;
  workspaceFocusId = null;
  messengerFocusId = null;
  seenMessageIds.clear();
  queuedInserts = [];
  hydrated = false;
  state = EMPTY;
  emit();
};
