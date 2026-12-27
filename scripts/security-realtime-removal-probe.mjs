#!/usr/bin/env node
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error('missing audit environment');

const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const createdUsers = [];
const createdProjects = [];
const channels = [];
let cleanupClient = null;
const run = randomUUID();
const password = `Vz!${randomUUID()}a9`;
const check = (condition, label) => {
  if (!condition) throw new Error(label);
  console.log(`PASS ${label}`);
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, timeoutMs = 20000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (predicate()) return true;
    await pause(100);
  }
  return false;
};

const base32Bytes = (value) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(value || '').toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const character of clean) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
  return Buffer.from(bytes);
};

const totp = (secret, at = Date.now()) => {
  const counter = Math.floor(at / 30000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', base32Bytes(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(number).padStart(6, '0');
};

const createUser = async (role, suffix) => {
  const email = `security-audit-${run}-${suffix}@example.invalid`;
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `Security audit ${suffix}`, role },
  });
  if (error || !data.user) throw new Error(`create_${suffix}`);
  createdUsers.push(data.user.id);
  const { error: profileError } = await service.from('profiles').upsert({
    id: data.user.id,
    email,
    name: `Security audit ${suffix}`,
    role,
    permissions: [],
    consent_privacy: true,
    consent_terms: true,
    consent_data_transfer: true,
    consent_marketing: false,
  });
  if (profileError) throw new Error(`profile_${suffix}`);
  const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: loginError } = await client.auth.signInWithPassword({ email, password });
  if (loginError) throw new Error(`login_${suffix}`);
  if (role === 'ADMIN') {
    const { data: enrolled, error: enrollError } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Security audit' });
    if (enrollError || !enrolled?.id || !enrolled?.totp?.secret) throw new Error('admin_mfa_enroll');
    const { error: verifyError } = await client.auth.mfa.challengeAndVerify({ factorId: enrolled.id, code: totp(enrolled.totp.secret) });
    if (verifyError) throw new Error('admin_mfa_verify');
    const { data: aal, error: aalError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError || aal.currentLevel !== 'aal2') throw new Error('admin_mfa_aal2');
  }
  return { id: data.user.id, client };
};

const cleanupAuditUsers = async () => {
  const { data, error } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw new Error('cleanup_list_users');
  const auditUsers = (data?.users || []).filter((user) => user.email?.startsWith('security-audit-') && user.email.endsWith('@example.invalid'));
  if (auditUsers.length > 0) throw new Error(`stale_audit_users:${auditUsers.length}`);
  return auditUsers.length;
};

const insertProject = async (designer, clientId, name) => {
  const { data, error } = await designer.client.from('projects').insert({ name, designer_id: designer.id }).select('id').single();
  if (error || !data?.id) throw new Error('project_setup:' + (error?.code || 'no_code') + ':' + (error?.message || 'no_data'));
  createdProjects.push(data.id);
  const { data: linked, error: linkError } = await designer.client
    .from('projects')
    .update({ client_id: clientId })
    .eq('id', data.id)
    .select('id');
  if (linkError || linked?.length !== 1) throw new Error('project_link:' + (linkError?.code || 'no_code'));
  return data.id;
};

const main = async () => {
try {
  const staleAuditUsers = await cleanupAuditUsers();
  console.log(`PASS stale_audit_users_removed count=${staleAuditUsers}`);
  const admin = await createUser('ADMIN', 'admin');
  cleanupClient = admin.client;
  const designerA = await createUser('DESIGNER', 'designer-a');
  const designerB = await createUser('DESIGNER', 'designer-b');
  const clientA = await createUser('CLIENT', 'client-a');
  const clientB = await createUser('CLIENT', 'client-b');
  const designerSession = await designerA.client.rpc('session_is_active');
  const designerProfile = await designerA.client.from('profiles').select('id, role').eq('id', designerA.id).single();
  check(!designerSession.error && designerSession.data === true, 'designer_session_is_active');
  check(!designerProfile.error && designerProfile.data?.role === 'DESIGNER', 'designer_profile_role_is_designer');
  const projectA = await insertProject(designerA, clientA.id, 'Security audit A');
  const projectB = await insertProject(designerB, clientB.id, 'Security audit B');

  const { data: fileA, error: fileError } = await service.from('files').insert({
    project_id: projectA,
    name: 'security-audit.txt',
    url: 'https://example.invalid/security-audit',
    type: 'other',
    tab_id: 'ABOUT',
    uploader_id: designerA.id,
    content_validation_status: 'LEGACY',
  }).select('id').single();
  if (fileError || !fileA?.id) throw new Error('file_setup');
  const { error: questionnaireError } = await service.from('project_questionnaires').insert({
    project_id: projectA,
    mode: 'default',
    answers: { audit: true },
    is_completed: false,
    telegram_epoch: 0,
  });
  if (questionnaireError) throw new Error('questionnaire_setup');

  const adminProjects = await admin.client.from('projects').select('id').in('id', [projectA, projectB]);
  check(!adminProjects.error && adminProjects.data.length === 2, 'admin_reads_both_projects');

  const foreignProject = await clientA.client.from('projects').select('id').eq('id', projectB);
  check(!foreignProject.error && foreignProject.data.length === 0, 'client_cannot_read_foreign_project');
  const foreignMessageWrite = await clientA.client.from('messages').insert({ project_id: projectB, sender_id: clientA.id, text: 'forbidden' });
  check(Boolean(foreignMessageWrite.error), 'client_cannot_write_foreign_chat');

  const forbiddenProjectEdit = await clientA.client.from('projects').update({ name: 'forbidden client edit' }).eq('id', projectA).select('id');
  check(Boolean(forbiddenProjectEdit.error) || forbiddenProjectEdit.data.length === 0, 'client_cannot_edit_project');

  await clientA.client.from('profiles').update({ role: 'ADMIN' }).eq('id', clientA.id);
  const { data: protectedProfile, error: protectedProfileError } = await service.from('profiles').select('role').eq('id', clientA.id).single();
  check(!protectedProfileError && protectedProfile.role === 'CLIENT', 'client_cannot_escalate_role');

  await clientA.client.from('projects').update({ client_id: clientA.id }).eq('id', projectB);
  const { data: protectedProject, error: protectedProjectError } = await service.from('projects').select('client_id').eq('id', projectB).single();
  check(!protectedProjectError && protectedProject.client_id === clientB.id, 'client_cannot_change_membership');

  const received = [];
  const receivedUnfiltered = [];
  const channel = clientA.client.channel(`security-removal-${run}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `project_id=eq.${projectA}` }, (payload) => {
      received.push(String(payload.new?.text || ''));
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
      receivedUnfiltered.push(String(payload.new?.text || ''));
    });
  channels.push({ client: clientA.client, channel });
  const subscribed = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('realtime_subscribe_timeout')), 10000);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timer);
        resolve(true);
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(timer);
        reject(new Error('realtime_subscribe_failed'));
      }
    });
  });
  await subscribed;
  // Realtime acknowledges the channel before the database change-data-capture
  // subscription is always visible on slower self-hosted instances.
  await pause(1500);

  const beforeMarker = `before-${run}`;
  const beforeInsert = await designerA.client.from('messages').insert({ project_id: projectA, sender_id: designerA.id, text: beforeMarker });
  if (beforeInsert.error) throw new Error('allowed_message_insert');
  const receivedBefore = await waitFor(() => received.includes(beforeMarker));
  if (!receivedBefore) {
    console.error(`realtime diagnostics filtered=${received.join(',')} unfiltered=${receivedUnfiltered.join(',')}`);
  }
  check(receivedBefore, 'participant_receives_realtime_before_removal');

  const removal = await designerA.client.from('projects').update({ client_id: clientB.id }).eq('id', projectA).select('id');
  check(!removal.error && removal.data.length === 1, 'designer_removes_project_participant');
  await pause(500);

  const ownProjectAfter = await clientA.client.from('projects').select('id').eq('id', projectA);
  const ownFilesAfter = await clientA.client.from('files').select('id').eq('project_id', projectA);
  const ownMessagesAfter = await clientA.client.from('messages').select('id').eq('project_id', projectA);
  const ownQuestionnaireAfter = await clientA.client.from('project_questionnaires').select('id').eq('project_id', projectA);
  check(!ownProjectAfter.error && ownProjectAfter.data.length === 0, 'removed_client_loses_project_read');
  check(!ownFilesAfter.error && ownFilesAfter.data.length === 0, 'removed_client_loses_file_read');
  check(!ownMessagesAfter.error && ownMessagesAfter.data.length === 0, 'removed_client_loses_chat_read');
  check(!ownQuestionnaireAfter.error && ownQuestionnaireAfter.data.length === 0, 'removed_client_loses_questionnaire_read');
  const removedWrite = await clientA.client.from('messages').insert({ project_id: projectA, sender_id: clientA.id, text: 'forbidden-after-removal' });
  check(Boolean(removedWrite.error), 'removed_client_loses_chat_write');

  const afterMarker = `after-${run}`;
  const afterInsert = await designerA.client.from('messages').insert({ project_id: projectA, sender_id: designerA.id, text: afterMarker });
  if (afterInsert.error) throw new Error('post_removal_message_insert');
  await pause(2500);
  check(!received.includes(afterMarker), 'removed_client_stops_receiving_realtime');

  console.log('security-realtime-removal-probe OK');
} finally {
  for (const entry of channels) await entry.client.removeChannel(entry.channel).catch(() => undefined);
  for (const projectId of createdProjects.reverse()) {
    const { error } = cleanupClient
      ? await cleanupClient.from('projects').delete().eq('id', projectId)
      : { error: new Error('admin cleanup client unavailable') };
    if (error) console.error(`cleanup project failed ${error.code || 'unknown'}`);
  }
  for (const userId of createdUsers.reverse()) {
    const { error: profileError } = await service.from('profiles').delete().eq('id', userId);
    if (profileError) console.error(`cleanup profile failed ${profileError.code || 'unknown'}`);
    const { error } = await service.auth.admin.deleteUser(userId);
    if (error) console.error(`cleanup user failed ${error.message}`);
  }
}
};

main().catch((error) => {
  console.error('security-realtime-removal-probe failed', error?.message || error);
  process.exitCode = 1;
});
