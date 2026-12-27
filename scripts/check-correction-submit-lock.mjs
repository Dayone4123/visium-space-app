/**
 * Instrumental check for CLIENT correction submit locks.
 * Mirrors VisualizationViewer.submitComment and ProjectWorkspace.handleApprovalSubmit.
 */
import { acquireSyncLock, releaseSyncLock } from '../services/syncSubmitLock.ts';

const delay = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

const createLock = () => ({ current: false });

const runViewerSubmit = async (ctx) => {
  if (!ctx.text) return 'skip';
  if (!acquireSyncLock(ctx.lock)) return 'ignored';
  ctx.started += 1;
  try {
    const already = ctx.inserted?.fileId === ctx.fileId && ctx.inserted?.body === ctx.text;
    if (!already) {
      ctx.addFileComment += 1;
      await delay();
      if (ctx.failComment) throw new Error('comment failed');
      ctx.inserted = { fileId: ctx.fileId, body: ctx.text };
    }
    ctx.updateFileStatus += 1;
    await delay();
    if (ctx.failStatus) throw new Error('status failed');
    ctx.inserted = null;
    ctx.completed += 1;
    return 'ran';
  } finally {
    releaseSyncLock(ctx.lock);
  }
};

const runApprovalSubmit = async (ctx) => {
  if (!ctx.text) return 'skip';
  if (!acquireSyncLock(ctx.lock)) return 'ignored';
  ctx.started += 1;
  try {
    const already = ctx.inserted?.fileId === ctx.fileId && ctx.inserted?.body === ctx.text;
    ctx.updateFileStatus += 1;
    await delay();
    if (ctx.failStatus) throw new Error('status failed');
    if (!already) {
      ctx.addFileComment += 1;
      await delay();
      if (ctx.failComment) throw new Error('comment failed');
      ctx.inserted = { fileId: ctx.fileId, body: ctx.text };
    }
    ctx.completed += 1;
    ctx.inserted = null;
    return 'ran';
  } finally {
    releaseSyncLock(ctx.lock);
  }
};

const assert = (cond, message) => {
  if (!cond) throw new Error(message);
};

const viewer = {
  lock: createLock(),
  fileId: 'file-1',
  text: 'E2E lock check',
  inserted: null,
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: false,
  failStatus: false,
};

const doubleClick = await Promise.all([
  runViewerSubmit(viewer),
  runViewerSubmit(viewer),
]);
assert(doubleClick.filter((r) => r === 'ran').length === 1, 'viewer double-click must run once');
assert(doubleClick.filter((r) => r === 'ignored').length === 1, 'viewer double-click must ignore once');
assert(viewer.addFileComment === 1, 'viewer addFileComment once');
assert(viewer.updateFileStatus === 1, 'viewer updateFileStatus once');
assert(viewer.completed === 1, 'viewer completed once');
assert(viewer.lock.current === false, 'viewer lock released after success');

const enterCtx = {
  lock: createLock(),
  fileId: 'file-1',
  text: 'E2E lock check',
  inserted: null,
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: false,
  failStatus: false,
};
const enterClick = await Promise.all([
  runViewerSubmit(enterCtx),
  runViewerSubmit(enterCtx),
]);
assert(enterClick.filter((r) => r === 'ran').length === 1, 'enter+click must run once');
assert(enterCtx.addFileComment === 1 && enterCtx.updateFileStatus === 1, 'enter+click mutations once');

const errCtx = {
  lock: createLock(),
  fileId: 'file-2',
  text: 'retry after error',
  inserted: null,
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: false,
  failStatus: true,
};
await runViewerSubmit(errCtx).catch(() => {});
assert(errCtx.lock.current === false, 'viewer lock released after error');
assert(errCtx.addFileComment === 1, 'failed attempt still inserted comment');
assert(errCtx.inserted?.body === 'retry after error', 'partial comment remembered');
errCtx.failStatus = false;
const retry = await runViewerSubmit(errCtx);
assert(retry === 'ran', 'retry after error must run');
assert(errCtx.addFileComment === 1, 'retry must not insert a second file_comments row');
assert(errCtx.updateFileStatus === 2, 'retry repeats status update only');
assert(errCtx.completed === 1, 'retry completes once');

const approval = {
  lock: createLock(),
  fileId: 'file-3',
  text: 'card correction',
  inserted: null,
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: false,
  failStatus: false,
};
const approvalDouble = await Promise.all([
  runApprovalSubmit(approval),
  runApprovalSubmit(approval),
]);
assert(approvalDouble.filter((r) => r === 'ran').length === 1, 'approval double-click must run once');
assert(approval.addFileComment === 1 && approval.updateFileStatus === 1, 'approval mutations once');
assert(approval.lock.current === false, 'approval lock released');

const approvalErr = {
  lock: createLock(),
  fileId: 'file-4',
  text: 'card retry',
  inserted: null,
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: true,
  failStatus: false,
};
await runApprovalSubmit(approvalErr).catch(() => {});
assert(approvalErr.lock.current === false, 'approval lock released after error');
assert(approvalErr.addFileComment === 1 && approvalErr.completed === 0, 'failed comment does not complete');
approvalErr.failComment = false;
await runApprovalSubmit(approvalErr);
assert(approvalErr.addFileComment === 2, 'approval retry after failed comment inserts on the successful attempt');
assert(approvalErr.completed === 1, 'approval retry completes once');

const approvalPartial = {
  lock: createLock(),
  fileId: 'file-5',
  text: 'already inserted',
  inserted: { fileId: 'file-5', body: 'already inserted' },
  started: 0,
  completed: 0,
  addFileComment: 0,
  updateFileStatus: 0,
  failComment: false,
  failStatus: false,
};
await runApprovalSubmit(approvalPartial);
assert(approvalPartial.addFileComment === 0, 'approval retry after successful comment must not insert again');
assert(approvalPartial.updateFileStatus === 1, 'approval retry still patches status');
assert(approvalPartial.completed === 1, 'approval persist retry completes');

console.log('correction submit lock: PASS');
console.log(JSON.stringify({
  viewerDoubleClick: doubleClick,
  viewerEnterClick: enterClick,
  viewerRetryCommentInserts: errCtx.addFileComment,
  approvalDouble: approvalDouble,
}, null, 2));
