import { OctopApiError } from '../errors';
import {
  baseUrlCandidates,
  cleartextAckStorageKey,
  cleartextOrigin,
  firstReachableBaseUrl,
  isCleartext,
  lastUsernameStorageKey,
  normalizeBaseUrl,
  serverHost,
  sharePageUrl,
} from '../urls';

describe('normalizeBaseUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(normalizeBaseUrl('octop.lan:8088')).toBe('https://octop.lan:8088');
  });

  it('preserves an explicit http scheme for LAN servers', () => {
    expect(normalizeBaseUrl('http://192.168.1.10:8088')).toBe('http://192.168.1.10:8088');
  });

  it('preserves an explicit http scheme and port for public IP servers', () => {
    expect(normalizeBaseUrl('http://203.0.113.10:8088')).toBe('http://203.0.113.10:8088');
  });

  it('strips trailing slash, path, query, and hash', () => {
    expect(normalizeBaseUrl('https://example.com/octop/dashboard?x=1#chat/')).toBe(
      'https://example.com',
    );
  });

  it('strips embedded username and password', () => {
    expect(normalizeBaseUrl('http://alice:secret@192.168.1.10:8088/path')).toBe(
      'http://192.168.1.10:8088',
    );
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeBaseUrl('  https://example.com  ')).toBe('https://example.com');
  });

  it('rejects empty and blank input', () => {
    expect(() => normalizeBaseUrl('')).toThrow('empty URL');
    expect(() => normalizeBaseUrl('   ')).toThrow('empty URL');
  });

  it('rejects unparsable input', () => {
    expect(() => normalizeBaseUrl('https://')).toThrow('invalid URL');
  });
});

describe('isCleartext', () => {
  it('detects http', () => {
    expect(isCleartext('http://10.0.0.2:8088')).toBe(true);
  });

  it('passes https', () => {
    expect(isCleartext('https://octop.example.com')).toBe(false);
  });
});

describe('cleartextOrigin', () => {
  it('keeps scheme host and port', () => {
    expect(cleartextOrigin('http://10.0.0.2:8088')).toBe('http://10.0.0.2:8088');
    expect(cleartextAckStorageKey('http://10.0.0.2:8088')).toBe(
      'octop.cleartextAck.http___10.0.0.2_8088',
    );
  });
});

describe('baseUrlCandidates', () => {
  it('tries https then http when no scheme is typed', () => {
    expect(baseUrlCandidates(' 192.168.1.10:8088/dashboard ')).toEqual([
      'https://192.168.1.10:8088',
      'http://192.168.1.10:8088',
    ]);
  });

  it('never downgrades an explicit https', () => {
    expect(baseUrlCandidates('https://octop.example.com')).toEqual(['https://octop.example.com']);
    expect(baseUrlCandidates('HTTPS://octop.example.com')).toEqual(['https://octop.example.com']);
  });

  it('keeps an explicit http as the only candidate', () => {
    expect(baseUrlCandidates('http://10.0.0.2:8088')).toEqual(['http://10.0.0.2:8088']);
  });

  it('rejects what normalizeBaseUrl rejects', () => {
    expect(() => baseUrlCandidates('  ')).toThrow('empty URL');
  });
});

describe('firstReachableBaseUrl', () => {
  const networkError = () => new OctopApiError(0, 'NETWORK_ERROR', 'Network request failed');
  const candidates = ['https://10.0.0.2:8088', 'http://10.0.0.2:8088'];

  it('keeps https when it answers', async () => {
    const probe = jest.fn(() => Promise.resolve());
    await expect(firstReachableBaseUrl(candidates, probe)).resolves.toBe(candidates[0]);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('falls back to http after a transport failure', async () => {
    const probe = jest.fn((base: string) =>
      base.startsWith('https:') ? Promise.reject(networkError()) : Promise.resolve(),
    );
    await expect(firstReachableBaseUrl(candidates, probe)).resolves.toBe(candidates[1]);
  });

  it('stops at the first server answer, even an error status', async () => {
    const answer = new OctopApiError(502, 'HTTP_502', 'bad gateway');
    const probe = jest.fn(() => Promise.reject(answer));
    await expect(firstReachableBaseUrl(candidates, probe)).rejects.toBe(answer);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('rethrows the last failure when nothing answers', async () => {
    const errors = [networkError(), networkError()];
    let call = 0;
    const probe = jest.fn(() => Promise.reject(errors[call++]));
    await expect(firstReachableBaseUrl(candidates, probe)).rejects.toBe(errors[1]);
    expect(probe).toHaveBeenCalledTimes(2);
  });
});

describe('serverHost', () => {
  it('returns the host with its port', () => {
    expect(serverHost('http://192.168.1.10:8088')).toBe('192.168.1.10:8088');
    expect(serverHost('https://example.com')).toBe('example.com');
  });

  it('falls back to the input when it cannot be parsed', () => {
    expect(serverHost('not a url')).toBe('not a url');
  });
});

describe('lastUsernameStorageKey', () => {
  it('keys each server separately with secure-store-safe characters', () => {
    const a = lastUsernameStorageKey('https://example.com');
    const b = lastUsernameStorageKey('http://192.168.1.10:8088');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(b).toMatch(/^[A-Za-z0-9._-]+$/);
  });
});

describe('sharePageUrl', () => {
  it('puts the share page beside the API on the same base URL', () => {
    expect(sharePageUrl('https://example.com', 'abcDEF0123456789_-')).toBe(
      'https://example.com/share/abcDEF0123456789_-',
    );
    expect(sharePageUrl('http://192.168.1.10:8088/', 'token')).toBe(
      'http://192.168.1.10:8088/share/token',
    );
  });
});
