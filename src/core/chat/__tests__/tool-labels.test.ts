import { ToolLabelCache, toolLabel } from '../tool-labels';

describe('toolLabel', () => {
  it('maps a known tool to its label and leaves anything else as it is', () => {
    const labels = { bash: 'Run command', web_fetch: 'Fetch page' };
    expect(toolLabel(labels, 'bash')).toBe('Run command');
    expect(toolLabel(labels, ' web_fetch ')).toBe('Fetch page');
    expect(toolLabel(labels, 'mcp/search')).toBe('mcp/search');
    expect(toolLabel(labels, 'Run command')).toBe('Run command');
    expect(toolLabel(labels, 'toString')).toBe('toString');
    expect(toolLabel(undefined, 'bash')).toBe('bash');
  });
});

describe('ToolLabelCache', () => {
  it('loads a key once and shares the in-flight request', async () => {
    const cache = new ToolLabelCache();
    const loader = jest.fn().mockResolvedValue({ bash: 'Run command' });
    const [a, b] = await Promise.all([cache.load('k', loader), cache.load('k', loader)]);
    expect(a).toEqual({ bash: 'Run command' });
    expect(b).toBe(a);
    await cache.load('k', loader);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.peek('k')).toBe(a);
  });

  it('remembers a server without the catalog as an empty one', async () => {
    const cache = new ToolLabelCache();
    const loader = jest.fn().mockResolvedValue(null);
    expect(await cache.load('k', loader)).toEqual({});
    await cache.load('k', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed load', async () => {
    const cache = new ToolLabelCache();
    const failing = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(cache.load('k', failing)).rejects.toThrow('offline');
    expect(cache.peek('k')).toBeUndefined();
    const ok = jest.fn().mockResolvedValue({ ls: 'List files' });
    expect(await cache.load('k', ok)).toEqual({ ls: 'List files' });
  });

  it('keeps locales apart', async () => {
    const cache = new ToolLabelCache();
    await cache.load('zh', () => Promise.resolve({ bash: '执行命令' }));
    await cache.load('en', () => Promise.resolve({ bash: 'Run command' }));
    expect(cache.peek('zh')).toEqual({ bash: '执行命令' });
    expect(cache.peek('en')).toEqual({ bash: 'Run command' });
  });
});
