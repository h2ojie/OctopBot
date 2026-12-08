import {
  enqueueUploads,
  knowledgeUploadPath,
  markUploadFailed,
  markUploading,
  nextQueuedUpload,
  removeUpload,
  retryUpload,
  uploadsIn,
  type KnowledgeUploadItem,
} from '../upload-queue';

function ids() {
  let n = 0;
  return () => `u${++n}`;
}

const pdf = { uri: 'file:///cache/a.pdf', filename: 'a.pdf', mimeType: 'application/pdf' };
const md = { uri: 'file:///cache/b.md', filename: 'b.md', mimeType: 'text/markdown', byteSize: 10 };

describe('enqueueUploads', () => {
  it('appends files in pick order as queued', () => {
    const queue = enqueueUploads([], [pdf, md], { kbId: 'kb1', folder: '', makeId: ids() });
    expect(queue.map(item => [item.id, item.filename, item.state])).toEqual([
      ['u1', 'a.pdf', 'queued'],
      ['u2', 'b.md', 'queued'],
    ]);
    expect(queue[0]).toMatchObject({ kbId: 'kb1', folder: '', uri: pdf.uri });
  });

  it('fails files over a known cap at once and lets unknown sizes through', () => {
    const big = { ...pdf, filename: 'big.pdf', byteSize: 30 * 1024 * 1024 };
    const queue = enqueueUploads([], [big, pdf], {
      kbId: 'kb1',
      folder: 'docs',
      maxBytes: 20 * 1024 * 1024,
      makeId: ids(),
    });
    expect(queue[0]).toMatchObject({ state: 'failed', error: { kind: 'tooLarge', maxMb: 20 } });
    expect(queue[1].state).toBe('queued');
  });
});

describe('queue transitions', () => {
  let queue: KnowledgeUploadItem[];
  beforeEach(() => {
    queue = enqueueUploads([], [pdf, md], { kbId: 'kb1', folder: '', makeId: ids() });
  });

  it('sends one file at a time, in order', () => {
    expect(nextQueuedUpload(queue)?.id).toBe('u1');
    queue = markUploading(queue, 'u1');
    expect(nextQueuedUpload(queue)).toBeUndefined();
    queue = removeUpload(queue, 'u1');
    expect(nextQueuedUpload(queue)?.id).toBe('u2');
  });

  it('records a failure and moves on to the next file', () => {
    queue = markUploading(queue, 'u1');
    queue = markUploadFailed(queue, 'u1', { kind: 'unsupportedType' });
    expect(queue[0]).toMatchObject({ state: 'failed', error: { kind: 'unsupportedType' } });
    expect(nextQueuedUpload(queue)?.id).toBe('u2');
  });

  it('retries a failed file by queueing it again without the old error', () => {
    queue = markUploadFailed(queue, 'u1', { kind: 'network' });
    queue = retryUpload(queue, 'u1');
    expect(queue[0].state).toBe('queued');
    expect(queue[0].error).toBeUndefined();
  });

  it('does not requeue a file that is not failed', () => {
    queue = markUploading(queue, 'u1');
    expect(retryUpload(queue, 'u1')[0].state).toBe('uploading');
  });

  it('clears a stale error when an upload starts', () => {
    queue = markUploadFailed(queue, 'u1', { kind: 'network' });
    expect(markUploading(queue, 'u1')[0].error).toBeUndefined();
  });
});

describe('uploadsIn', () => {
  it('scopes the queue to one folder of one base', () => {
    let queue = enqueueUploads([], [pdf], { kbId: 'kb1', folder: '', makeId: () => 'a' });
    queue = enqueueUploads(queue, [md], { kbId: 'kb1', folder: 'docs', makeId: () => 'b' });
    queue = enqueueUploads(queue, [md], { kbId: 'kb2', folder: '', makeId: () => 'c' });
    expect(uploadsIn(queue, 'kb1', '').map(item => item.id)).toEqual(['a']);
    expect(uploadsIn(queue, 'kb1', 'docs').map(item => item.id)).toEqual(['b']);
  });
});

describe('knowledgeUploadPath', () => {
  it('joins the folder and the file name', () => {
    expect(knowledgeUploadPath('', 'a.pdf')).toBe('a.pdf');
    expect(knowledgeUploadPath('docs/2026', 'a.pdf')).toBe('docs/2026/a.pdf');
    expect(knowledgeUploadPath('/docs/', 'a.pdf')).toBe('docs/a.pdf');
  });
});
