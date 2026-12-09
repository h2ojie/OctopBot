import { ChatApi, ResumeStreamInterrupted } from '../chat';
import { OctopApiError } from '../errors';
import { HttpClient, type FetchLike } from '../http';
import type { ServerFrame } from '../types';

const encoder = new TextEncoder();

/** A response whose body the test feeds chunk by chunk. */
function streamingResponse() {
  const queue: ({ done: true } | { done: false; value: Uint8Array } | Error)[] = [];
  let waiting: ((item: (typeof queue)[number]) => void) | null = null;
  const deliver = (item: (typeof queue)[number]) => {
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve(item);
    } else {
      queue.push(item);
    }
  };
  const reader = {
    read: () =>
      new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
        const settle = (item: (typeof queue)[number]) => {
          if (item instanceof Error) {
            reject(item);
          } else {
            resolve(item);
          }
        };
        const next = queue.shift();
        if (next) {
          settle(next);
        } else {
          waiting = settle;
        }
      }),
  };
  const response = {
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: { getReader: () => reader },
  } as unknown as Response;
  return {
    response,
    chunk: (text: string) => deliver({ done: false, value: encoder.encode(text) }),
    finish: () => deliver({ done: true }),
    fail: () => deliver(new Error('connection reset')),
  };
}

function makeApi() {
  const http = new HttpClient({
    baseUrl: 'https://octop.example.com',
    getToken: () => Promise.resolve('token-1'),
    onTokenRenewed: () => Promise.resolve(),
    onUnauthorized: () => undefined,
  });
  return new ChatApi(http);
}

const BODY = { thread_id: 'thr_1', pending_id: 'p1', decisions: [{ type: 'approve' as const }] };

/** Lets pending promise callbacks run. */
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => {
  jest.useRealTimers();
});

describe('ChatApi.resumeHitl', () => {
  it('hands each frame over as soon as its event arrives', async () => {
    const stream = streamingResponse();
    const fetchImpl = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(() =>
      Promise.resolve(stream.response),
    );
    const api = makeApi();
    const frames: ServerFrame[] = [];
    const done = api.resumeHitl('main', BODY, frame => frames.push(frame), { fetch: fetchImpl });

    await tick();
    stream.chunk('event: chunk\ndata: {"type":"token","content":"Hel');
    await tick();
    expect(frames).toEqual([]);
    stream.chunk('lo"}\n\n');
    await tick();
    expect(frames).toEqual([{ type: 'token', content: 'Hello' }]);

    stream.chunk('event: chunk\r\ndata: {"type":"done"}\r\n\r\n');
    stream.finish();
    await done;
    expect(frames.map(frame => frame.type)).toEqual(['token', 'done']);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://octop.example.com/api/agents/main/chat/hitl/resume');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer token-1');
  });

  it('reads the whole body when the transport cannot stream it', async () => {
    const wire =
      'event: chunk\ndata: {"type":"token","content":"研究"}\n\nevent: chunk\ndata: {"type":"done"}\n\n';
    const fetchImpl: FetchLike = () => Promise.resolve(new Response(wire, { status: 200 }));
    const api = makeApi();
    const frames: ServerFrame[] = [];
    // A Response built from a string still exposes `body`; hide it to take
    // the buffered path the way React Native's fetch does.
    const buffered: FetchLike = async (url, init) => {
      const response = await fetchImpl(url, init);
      Object.defineProperty(response, 'body', { value: undefined });
      return response;
    };
    await api.resumeHitl('main', BODY, frame => frames.push(frame), { fetch: buffered });
    expect(frames).toEqual([{ type: 'token', content: '研究' }, { type: 'done' }]);
  });

  it('keeps a slow turn alive as long as bytes keep arriving', async () => {
    jest.useFakeTimers();
    const stream = streamingResponse();
    const api = makeApi();
    const frames: ServerFrame[] = [];
    const done = api.resumeHitl('main', BODY, frame => frames.push(frame), {
      fetch: () => Promise.resolve(stream.response),
      idleTimeoutMs: 1_000,
    });
    await jest.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 5; i += 1) {
      await jest.advanceTimersByTimeAsync(900);
      stream.chunk('data: {"type":"reasoning","content":"."}\n\n');
      await jest.advanceTimersByTimeAsync(0);
    }
    stream.chunk('data: {"type":"done"}\n\n');
    stream.finish();
    await done;
    expect(frames).toHaveLength(6);
  });

  it('reports an idle stream as interrupted, not as a failed request', async () => {
    jest.useFakeTimers();
    const stream = streamingResponse();
    const api = makeApi();
    const frames: ServerFrame[] = [];
    // A real transport rejects a pending read when its signal aborts.
    const fetchImpl: FetchLike = (_url, init) => {
      init.signal?.addEventListener('abort', () => stream.fail());
      return Promise.resolve(stream.response);
    };
    const done = api.resumeHitl('main', BODY, frame => frames.push(frame), {
      fetch: fetchImpl,
      idleTimeoutMs: 1_000,
    });
    const outcome = expect(done).rejects.toEqual(new ResumeStreamInterrupted('idle'));
    await jest.advanceTimersByTimeAsync(0);
    stream.chunk('data: {"type":"token","content":"a"}\n\n');
    await jest.advanceTimersByTimeAsync(1_000);
    await outcome;
    expect(frames).toEqual([{ type: 'token', content: 'a' }]);
  });

  it('reports a dropped stream as interrupted', async () => {
    const stream = streamingResponse();
    const api = makeApi();
    const done = api.resumeHitl('main', BODY, () => undefined, {
      fetch: () => Promise.resolve(stream.response),
    });
    await tick();
    stream.fail();
    await expect(done).rejects.toBeInstanceOf(ResumeStreamInterrupted);
  });

  it('keeps request failures as API errors so the pause can be answered again', async () => {
    const api = makeApi();
    await expect(
      api.resumeHitl('main', BODY, () => undefined, {
        fetch: () => Promise.reject(new Error('offline')),
      }),
    ).rejects.toBeInstanceOf(OctopApiError);

    const rejected: FetchLike = () =>
      Promise.resolve(
        new Response(JSON.stringify({ detail: 'decision count mismatch' }), { status: 400 }),
      );
    await expect(
      api.resumeHitl('main', BODY, () => undefined, { fetch: rejected }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('times out a request that never gets a response as a request failure', async () => {
    jest.useFakeTimers();
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const api = makeApi();
    const done = api.resumeHitl('main', BODY, () => undefined, {
      fetch: hanging,
      idleTimeoutMs: 1_000,
    });
    const outcome = expect(done).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await jest.advanceTimersByTimeAsync(1_000);
    await outcome;
  });

  it('rethrows when the caller aborts', async () => {
    const stream = streamingResponse();
    const controller = new AbortController();
    const fetchImpl: FetchLike = (_url, init) => {
      init.signal?.addEventListener('abort', () => stream.fail());
      return Promise.resolve(stream.response);
    };
    const api = makeApi();
    const done = api.resumeHitl('main', BODY, () => undefined, {
      fetch: fetchImpl,
      signal: controller.signal,
    });
    await tick();
    controller.abort();
    await expect(done).rejects.not.toBeInstanceOf(ResumeStreamInterrupted);
  });
});

it('treats EOF after successful admission without a terminal frame as an interrupted resume', async () => {
  const frame = jest.fn();
  await expect(
    makeApi().resumeHitl('main', BODY, frame, {
      fetch: () => Promise.resolve(new Response('data: {"type":"token","content":"partial"}\n\n')),
      idleTimeoutMs: 1000,
    }),
  ).rejects.toEqual(new ResumeStreamInterrupted('eof'));
  expect(frame.mock.calls).toEqual([[{ type: 'token', content: 'partial' }]]);
});
