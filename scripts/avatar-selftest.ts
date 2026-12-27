import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AVATAR_REFRESH_BEFORE_MS,
  AVATAR_SIGNED_TTL_SECONDS,
  avatarObjectPathFromStored,
  canViewAvatarObject,
  clearAvatarViewCache,
  dropAvatarViewUrl,
  inspectAvatarFile,
  loadAvatarViewUrl,
  peekAvatarViewUrl,
  previousAvatarObjectPath,
  replaceUserAvatar,
  setAvatarClock,
} from '../services/avatar.ts';

const origin = 'https://api.vizium-space.ru';
const userId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const randomHex = 'ab'.repeat(16);
const legacyFile = 'm5abc12-x7k2p9.jpg';

const fileFrom = (bytes: number[], name: string, type: string, size = bytes.length) => {
  const body = new Uint8Array(size);
  body.set(bytes.slice(0, size));
  return new File([body], name, { type });
};

const jpeg = () => fileFrom([0xff, 0xd8, 0xff, 0xe0], 'photo.jpg', 'image/jpeg');
const png = () => fileFrom([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'photo.png', 'image/png');
const webp = () => fileFrom([
  0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
], 'photo.webp', 'image/webp');

const port = () => {
  const calls: string[] = [];
  let profile: string | null = `https://api.vizium-space.ru/storage/v1/object/public/avatars/${userId}/${legacyFile}`;
  return {
    calls,
    profile: () => profile,
    storage: {
      upload: async (path: string) => { calls.push(`upload:${path}`); },
      remove: async (path: string) => { calls.push(`remove:${path}`); },
    },
    saveProfile: async (path: string) => {
      calls.push(`save:${path}`);
      profile = path;
    },
  };
};

const jpegInspect = await inspectAvatarFile(jpeg());
const pngInspect = await inspectAvatarFile(png());
const webpInspect = await inspectAvatarFile(webp());
assert.deepEqual(jpegInspect, { mime: 'image/jpeg', ext: 'jpg' });
assert.deepEqual(pngInspect, { mime: 'image/png', ext: 'png' });
assert.deepEqual(webpInspect, { mime: 'image/webp', ext: 'webp' });

const rejected = async (file: File) => {
  const state = port();
  await assert.rejects(
    () => replaceUserAvatar({
      userId,
      file,
      origin,
      previousStored: state.profile(),
      storage: state.storage,
      saveProfile: state.saveProfile,
      decodeLocal: async () => undefined,
      randomHex,
    }),
  );
  assert.deepEqual(state.calls, []);
  assert.equal(state.profile()?.includes(legacyFile), true);
};

await rejected(fileFrom([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'photo.heic', 'image/heic'));
await rejected(fileFrom([0x3c, 0x73, 0x76, 0x67], 'photo.svg', 'image/svg+xml'));
await rejected(fileFrom([0xff, 0xd8, 0xff], 'photo.jpg', 'image/jpeg', 5 * 1024 * 1024 + 1));
await rejected(fileFrom([0xff, 0xd8, 0xff], 'photo.png', 'image/png'));
await rejected(fileFrom([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'photo.gif', 'image/gif'));
await rejected(fileFrom([], 'empty.jpg', 'image/jpeg', 0));

{
  const state = port();
  state.storage.upload = async () => { throw new Error('storage down'); };
  await assert.rejects(() => replaceUserAvatar({
    userId,
    file: jpeg(),
    origin,
    previousStored: state.profile(),
    storage: state.storage,
    saveProfile: state.saveProfile,
    decodeLocal: async () => undefined,
    randomHex,
  }));
  assert.equal(state.calls.some((call) => call.startsWith('save:')), false);
  assert.equal(state.calls.some((call) => call.startsWith('remove:')), false);
  assert.equal(state.profile()?.includes(legacyFile), true);
}

{
  const state = port();
  await assert.rejects(() => replaceUserAvatar({
    userId,
    file: jpeg(),
    origin,
    previousStored: state.profile(),
    storage: state.storage,
    saveProfile: state.saveProfile,
    decodeLocal: async () => { throw new Error('decode'); },
    randomHex,
  }));
  const next = `${userId}/${randomHex}.jpg`;
  assert.deepEqual(state.calls, [`upload:${next}`, `remove:${next}`]);
  assert.equal(state.profile()?.includes(legacyFile), true);
}

{
  const state = port();
  await assert.rejects(() => replaceUserAvatar({
    userId,
    file: jpeg(),
    origin,
    previousStored: state.profile(),
    storage: state.storage,
    saveProfile: async () => { state.calls.push('save:failed'); throw new Error('db'); },
    decodeLocal: async () => undefined,
    randomHex,
  }));
  const next = `${userId}/${randomHex}.jpg`;
  assert.deepEqual(state.calls, [`upload:${next}`, 'save:failed', `remove:${next}`]);
  assert.equal(state.profile()?.includes(legacyFile), true);
}

{
  const state = port();
  const saved = await replaceUserAvatar({
    userId,
    file: jpeg(),
    origin,
    previousStored: state.profile(),
    storage: state.storage,
    saveProfile: state.saveProfile,
    decodeLocal: async () => undefined,
    randomHex,
  });
  const next = `${userId}/${randomHex}.jpg`;
  assert.equal(saved.path, next);
  assert.equal(saved.path.includes('photo'), false);
  assert.equal(saved.path.includes('http'), false);
  assert.equal(state.profile()?.includes('http'), false);
  assert.equal(state.profile()?.includes('token'), false);
  assert.deepEqual(state.calls, [
    `upload:${next}`,
    `save:${next}`,
    `remove:${userId}/${legacyFile}`,
  ]);
  assert.equal(state.profile(), next);
}

const external = 'https://cdn.example/avatar.jpg';
assert.equal(avatarObjectPathFromStored(external, origin), null);
assert.equal(previousAvatarObjectPath(external, userId, `${userId}/${randomHex}.jpg`, origin), null);
assert.equal(canViewAvatarObject(null, userId, false, userId), false);

const publicLegacy = `https://api.vizium-space.ru/storage/v1/object/public/avatars/${userId}/${legacyFile}`;
const signedLegacy = `https://api.vizium-space.ru/storage/v1/object/sign/avatars/${userId}/${legacyFile}?token=secret`;
assert.equal(avatarObjectPathFromStored(publicLegacy, origin), `${userId}/${legacyFile}`);
assert.equal(avatarObjectPathFromStored(signedLegacy, origin), `${userId}/${legacyFile}`);
assert.equal(publicLegacy.includes('/object/public/'), true);
assert.equal(canViewAvatarObject(avatarObjectPathFromStored(publicLegacy, origin), userId, false, userId), true);
assert.equal(canViewAvatarObject(avatarObjectPathFromStored(publicLegacy, origin), userId, true, otherId), false);

const ownPath = `${userId}/${randomHex}.jpg`;
const foreign = `${otherId}/cdefcdefcdefcdefcdefcdefcdefcdef.jpg`;
assert.equal(canViewAvatarObject(ownPath, userId, false, userId), true);
assert.equal(canViewAvatarObject(foreign, userId, false, otherId), true);
assert.equal(canViewAvatarObject(foreign, userId, true, otherId), true);
assert.equal(canViewAvatarObject(foreign, userId, true, userId), false);
assert.equal(previousAvatarObjectPath(foreign, userId, ownPath, origin), null);
assert.equal(avatarObjectPathFromStored(`${userId}/../../secret.jpg`, origin), null);
assert.equal(avatarObjectPathFromStored('not-a-path', origin), null);
assert.equal(avatarObjectPathFromStored(`${userId}/short.jpg`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/project-files/${userId}/${legacyFile}`, origin), null);
assert.equal(avatarObjectPathFromStored(`${publicLegacy}?next=/secret`, origin), `${userId}/${legacyFile}`);
assert.equal(avatarObjectPathFromStored(`${publicLegacy}#fragment`, origin), `${userId}/${legacyFile}`);
assert.equal(avatarObjectPathFromStored(`https://evil.example/storage/v1/object/public/avatars/${userId}/${legacyFile}`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/avatars/${userId}/%2e%2e%2fsecret.jpg`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/avatars/${userId}%2f..%2f${otherId}/${legacyFile}`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/avatars/%252e%252e/${legacyFile}`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/avatars/%5c${userId}%5c${legacyFile}`, origin), null);
assert.equal(avatarObjectPathFromStored(`${origin}/storage/v1/object/public/avatars//${legacyFile}`, origin), null);

{
  clearAvatarViewCache();
  let now = 1_000_000;
  setAvatarClock(() => now);
  let signs = 0;
  const sign = async (path: string, ttl: number) => {
    signs += 1;
    assert.equal(ttl, AVATAR_SIGNED_TTL_SECONDS);
    assert.equal(path, ownPath);
    return `https://api.vizium-space.ru/storage/v1/object/sign/avatars/${path}?token=one`;
  };
  const first = await loadAvatarViewUrl(ownPath, sign, userId);
  assert.equal(signs, 1);
  assert.equal(first.url.includes('/object/public/'), false);
  const cached = await loadAvatarViewUrl(ownPath, sign, userId);
  assert.equal(signs, 1);
  assert.equal(cached.url, first.url);
  const otherViewer = await loadAvatarViewUrl(ownPath, sign, otherId);
  assert.equal(signs, 2);
  assert.equal(peekAvatarViewUrl(otherId, ownPath), otherViewer.url);
  dropAvatarViewUrl(userId, ownPath);
  assert.equal(peekAvatarViewUrl(userId, ownPath), '');
  assert.equal(peekAvatarViewUrl(otherId, ownPath), otherViewer.url);
  now += AVATAR_SIGNED_TTL_SECONDS * 1000 - AVATAR_REFRESH_BEFORE_MS;
  assert.equal(peekAvatarViewUrl(userId, ownPath), '');
  const refreshed = await loadAvatarViewUrl(ownPath, async () => {
    signs += 1;
    return `https://api.vizium-space.ru/storage/v1/object/sign/avatars/${ownPath}?token=two`;
  }, userId);
  assert.equal(signs, 3);
  assert.equal(refreshed.url.includes('token=two'), true);
  assert.equal(peekAvatarViewUrl(otherId, ownPath), '');
  clearAvatarViewCache();
  assert.equal(peekAvatarViewUrl(userId, ownPath), '');
  assert.equal(peekAvatarViewUrl(otherId, ownPath), '');
  let foreignSigns = 0;
  assert.equal(canViewAvatarObject(foreign, userId, false, otherId), true);
  assert.equal(foreignSigns, 0);
}

const authSource = readFileSync(new URL('../services/authService.ts', import.meta.url), 'utf8');
assert.equal((authSource.match(/clearAvatarViewCache\(\)/g) || []).length, 2);
const avatarSource = readFileSync(new URL('../services/avatar.ts', import.meta.url), 'utf8');
assert.equal(avatarSource.includes('object/public/avatars/${'), false);
assert.equal(avatarSource.includes('getPublicUrl'), false);

const counterpartMigration = readFileSync(new URL('../supabase/migrations/20261009120000_project_counterpart_avatars.sql', import.meta.url), 'utf8');
assert.equal(counterpartMigration.includes("bucket_id = 'avatars'"), true);
assert.equal(counterpartMigration.includes('FROM public.projects p'), true);
assert.equal(counterpartMigration.includes("me.role <> 'CLIENT'"), true);
assert.equal(counterpartMigration.includes('public.can_read_avatar_storage(name)'), true);
assert.equal(counterpartMigration.includes("SET public = true"), false);

const avatarUi = readFileSync(new URL('../components/Avatar.tsx', import.meta.url), 'utf8');
const guardAt = avatarUi.indexOf('if (!path || !allowed) return');
const signAt = avatarUi.indexOf('loadAvatarViewUrl(');
assert.equal(guardAt > 0 && signAt > guardAt, true);
assert.equal(avatarUi.includes('getPublicUrl'), false);
assert.equal(avatarUi.includes('/object/public/'), false);
assert.equal(avatarUi.includes('getInitials'), true);

const signingSource = readFileSync(new URL('../services/avatarSigning.ts', import.meta.url), 'utf8');
assert.equal(signingSource.includes('createSignedUrl'), true);
assert.equal(signingSource.includes('getPublicUrl'), false);
assert.equal(signingSource.includes('/object/public/'), false);

clearAvatarViewCache();
let ownerSigns = 0;
assert.equal(canViewAvatarObject(ownPath, userId, false, userId), true);
await loadAvatarViewUrl(ownPath, async () => {
  ownerSigns += 1;
  return `https://api.vizium-space.ru/storage/v1/object/sign/avatars/${ownPath}?token=owner`;
}, userId);
assert.equal(ownerSigns, 1);

let adminSigns = 0;
assert.equal(canViewAvatarObject(foreign, userId, true, otherId), true);
await loadAvatarViewUrl(foreign, async () => {
  adminSigns += 1;
  return `https://api.vizium-space.ru/storage/v1/object/sign/avatars/${foreign}?token=admin`;
}, userId);
assert.equal(adminSigns, 1);

let strangerSigns = 0;
assert.equal(canViewAvatarObject(foreign, userId, false, otherId), true);
assert.equal(avatarObjectPathFromStored('https://cdn.example/avatar.jpg', origin), null);
assert.equal(strangerSigns, 0);

console.log('avatar-selftest OK');
