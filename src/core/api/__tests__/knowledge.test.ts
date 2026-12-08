import { CronApi, KnowledgeApi, PREVIEW_TIMEOUT_MS } from '../knowledge';
import type { HttpClient } from '../http';

function fakeHttp() {
  const calls: { path: string; body?: unknown }[] = [];
  const http = {
    get: (path: string) => {
      calls.push({ path });
      return Promise.resolve([]);
    },
    post: (path: string, body?: unknown) => {
      calls.push({ path, body });
      return Promise.resolve(undefined);
    },
    put: (path: string, body?: unknown) => {
      calls.push({ path, body });
      return Promise.resolve(undefined);
    },
    patch: (path: string, body?: unknown) => {
      calls.push({ path, body });
      return Promise.resolve(undefined);
    },
    delete: (path: string) => {
      calls.push({ path });
      return Promise.resolve(undefined);
    },
  } as unknown as HttpClient;
  return { http, calls };
}

describe('KnowledgeApi request shapes', () => {
  it('lists bases and documents with encoded prefix', async () => {
    const { http, calls } = fakeHttp();
    const api = new KnowledgeApi(http);
    await api.bases();
    await api.documents('kb1');
    await api.documents('kb1', 'docs/sub folder');
    expect(calls.map(c => c.path)).toEqual([
      '/api/knowledge-bases',
      '/api/knowledge-bases/kb1/documents',
      '/api/knowledge-bases/kb1/documents?prefix=docs%2Fsub%20folder',
    ]);
  });

  it('unwraps preview JSON envelope to plain text', async () => {
    const http = {
      get: jest.fn().mockResolvedValue({
        id: 'd1',
        filename: 'note.md',
        text: '# Hello\n\nbody',
      }),
    } as unknown as HttpClient;
    await expect(new KnowledgeApi(http).preview('kb1', 'd1')).resolves.toBe('# Hello\n\nbody');
    expect(http.get).toHaveBeenCalledWith('/api/knowledge-bases/kb1/documents/d1/preview', {
      signal: undefined,
      timeoutMs: PREVIEW_TIMEOUT_MS,
    });
  });

  it('gives the preview a long timeout and forwards cancellation', async () => {
    const http = { get: jest.fn().mockResolvedValue({ text: 'x' }) } as unknown as HttpClient;
    const controller = new AbortController();
    await new KnowledgeApi(http).preview('kb1', 'd1', { signal: controller.signal });
    expect(http.get).toHaveBeenCalledWith(expect.any(String), {
      signal: controller.signal,
      timeoutMs: PREVIEW_TIMEOUT_MS,
    });
    expect(PREVIEW_TIMEOUT_MS).toBeGreaterThan(15_000);
  });

  it('accepts a plain-string preview response', async () => {
    const http = {
      get: jest.fn().mockResolvedValue('raw preview'),
    } as unknown as HttpClient;
    await expect(new KnowledgeApi(http).preview('kb1', 'd1')).resolves.toBe('raw preview');
  });

  it('creates a private base with a description', async () => {
    const { http, calls } = fakeHttp();
    await new KnowledgeApi(http).createBase('My Schedule', 'Rolling device schedule');
    expect(calls[0]).toEqual({
      path: '/api/knowledge-bases',
      body: { name: 'My Schedule', description: 'Rolling device schedule', shared: false },
    });
  });

  it('creates a markdown text document with content', async () => {
    const { http, calls } = fakeHttp();
    await new KnowledgeApi(http).createTextDocument('kb1', {
      name: 'schedule.md',
      content: '# Schedule',
    });
    expect(calls[0]).toEqual({
      path: '/api/knowledge-bases/kb1/documents/text',
      body: { name: 'schedule.md', format: 'md', content: '# Schedule' },
    });
  });

  it('creates a plain-text document when format is txt', async () => {
    const { http, calls } = fakeHttp();
    await new KnowledgeApi(http).createTextDocument('kb1', {
      name: 'notes.txt',
      content: 'hi',
      format: 'txt',
    });
    expect(calls[0].body).toMatchObject({ format: 'txt' });
  });

  it('creates a text document inside a folder when a path is given', async () => {
    const { http, calls } = fakeHttp();
    await new KnowledgeApi(http).createTextDocument('kb1', {
      name: 'Meeting',
      content: '',
      path: 'notes/2026',
    });
    expect(calls[0].body).toEqual({
      name: 'Meeting',
      format: 'md',
      content: '',
      path: 'notes/2026',
    });
  });

  it('builds base and document management requests', async () => {
    const http = {
      get: jest.fn().mockResolvedValue({}),
      post: jest.fn().mockResolvedValue({}),
      patch: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue(undefined),
    } as unknown as HttpClient;
    const api = new KnowledgeApi(http);
    await api.base('kb1');
    await api.renameBase('kb1', 'Handbook');
    await api.deleteBase('kb1');
    await api.renameDocument('kb1', 'd1', 'plan.md');
    await api.deleteDocument('kb1', 'd1');
    await api.reindexDocument('kb1', 'd1');
    expect(http.get).toHaveBeenCalledWith('/api/knowledge-bases/kb1');
    expect(http.patch).toHaveBeenCalledWith('/api/knowledge-bases/kb1', { name: 'Handbook' });
    expect(http.delete).toHaveBeenNthCalledWith(1, '/api/knowledge-bases/kb1');
    expect(http.post).toHaveBeenNthCalledWith(1, '/api/knowledge-bases/kb1/documents/d1/rename', {
      new_name: 'plan.md',
    });
    expect(http.delete).toHaveBeenNthCalledWith(2, '/api/knowledge-bases/kb1/documents/d1');
    expect(http.post).toHaveBeenNthCalledWith(2, '/api/knowledge-bases/kb1/documents/d1/reindex');
  });

  it('uploads a file as multipart field `upload` with its relative path', async () => {
    const postForm = jest.fn().mockResolvedValue({ id: 'd1', status: 'pending' });
    const http = { postForm } as unknown as HttpClient;
    await new KnowledgeApi(http).upload(
      'kb1',
      new Blob(['x'], { type: 'application/pdf' }),
      'docs/a.pdf',
    );
    expect(postForm).toHaveBeenCalledWith(
      '/api/knowledge-bases/kb1/documents',
      expect.any(FormData),
      { signal: undefined, timeoutMs: 300_000 },
    );
    const form = postForm.mock.calls[0][1] as FormData;
    expect(form.has('upload')).toBe(true);
    expect(form.get('path')).toBe('docs/a.pdf');
  });

  it('reads the capability endpoint', async () => {
    const http = { get: jest.fn().mockResolvedValue({ usable: true }) } as unknown as HttpClient;
    await new KnowledgeApi(http).capability();
    expect(http.get).toHaveBeenCalledWith('/api/knowledge-bases/capability');
  });

  it('updates document content', async () => {
    const { http, calls } = fakeHttp();
    await new KnowledgeApi(http).updateTextContent('kb1', 'doc1', '# Updated');
    expect(calls[0]).toEqual({
      path: '/api/knowledge-bases/kb1/documents/doc1/content',
      body: { content: '# Updated' },
    });
  });
});

describe('CronApi request shapes', () => {
  it('builds cron CRUD paths', async () => {
    const { http, calls } = fakeHttp();
    const api = new CronApi(http);
    await api.settings();
    await api.list('a1');
    await api.get('a1', 'c1');
    await api.create('a1', { trigger: 'cron:0 9 * * *', prompt: 'standup', enabled: true });
    await api.update('a1', 'c1', { enabled: false });
    await api.remove('a1', 'c1');
    await api.runNow('a1', 'c1');
    expect(calls.map(c => c.path)).toEqual([
      '/api/cron/settings',
      '/api/agents/a1/cron',
      '/api/agents/a1/cron/c1',
      '/api/agents/a1/cron',
      '/api/agents/a1/cron/c1',
      '/api/agents/a1/cron/c1',
      '/api/agents/a1/cron/c1/run-now',
    ]);
    expect(calls[3].body).toMatchObject({ trigger: 'cron:0 9 * * *', enabled: true });
    expect(calls[4].body).toEqual({ enabled: false });
  });

  it('pages run history with 1-based page and page_size', async () => {
    const { http, calls } = fakeHttp();
    await new CronApi(http).runs('a1', 'c1', 2, 10);
    expect(calls[0].path).toBe('/api/agents/a1/cron/c1/runs?page=2&page_size=10');
  });

  it('forwards task_type so routines run as agent turns, not text reminders', async () => {
    const { http, calls } = fakeHttp();
    const api = new CronApi(http);
    await api.create('a1', {
      trigger: 'cron:0 9 * * *',
      prompt: 'brief me',
      enabled: true,
      task_type: 'agent',
    });
    expect(calls[0].body).toMatchObject({ task_type: 'agent' });
  });
});
