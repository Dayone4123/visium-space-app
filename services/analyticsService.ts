import { supabase } from './supabase';
import { UserRole } from '../types';

export interface AnalyticsSummary {
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  designers: number;
  clients: number;
  blockedProfiles: number;
  files: number;
}

export interface AnalyticsConnection {
  connectedProjects: number;
  awaitingProjects: number;
  withoutClientProjects: number;
  uniqueClients: number;
  maxLinkedUsers: number;
}

export interface AnalyticsBreakdownItem {
  id: string;
  label: string;
  count: number;
}

export interface AnalyticsTrendPoint {
  month: string;
  projects: number;
  registrations: number;
}

export interface AnalyticsAttentionProject {
  id: string;
  name: string;
  stageId: string;
  progress: number;
  clientConnected: boolean;
  pendingDecisions: number;
}

export interface AnalyticsDesignerRow {
  id: string;
  name: string;
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  connectedProjects: number;
}

export interface WorkspaceAnalyticsData {
  role: UserRole.ADMIN | UserRole.DESIGNER;
  scopeLabel: string;
  generatedAt: string;
  summary: AnalyticsSummary;
  connection: AnalyticsConnection;
  stages: AnalyticsBreakdownItem[];
  decisions: AnalyticsBreakdownItem[];
  trend: AnalyticsTrendPoint[];
  attentionProjects: AnalyticsAttentionProject[];
  topDesigners: AnalyticsDesignerRow[];
  operations: {
    pendingDeletionRequests: number;
    unreadSupportMessages: number;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isAnalyticsPayload = (value: unknown): value is WorkspaceAnalyticsData => {
  if (!isRecord(value) || !isRecord(value.summary) || !isRecord(value.connection)) return false;
  return (value.role === UserRole.ADMIN || value.role === UserRole.DESIGNER)
    && typeof value.scopeLabel === 'string'
    && typeof value.generatedAt === 'string'
    && Array.isArray(value.stages)
    && Array.isArray(value.decisions)
    && Array.isArray(value.trend)
    && Array.isArray(value.attentionProjects)
    && Array.isArray(value.topDesigners)
    && isRecord(value.operations);
};

export const fetchWorkspaceAnalytics = async (): Promise<WorkspaceAnalyticsData> => {
  const { data, error } = await supabase.rpc('get_workspace_analytics');
  if (error) throw error;
  if (!isAnalyticsPayload(data)) throw new Error('Сервис аналитики вернул данные неизвестного формата.');
  return data;
};
