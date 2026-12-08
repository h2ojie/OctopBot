import { OctopApiError } from '@/core/api/errors';
import { dictFor } from '@/i18n/strings';
import { sttErrorMessage } from '@/utils/stt-error';

const voice = dictFor('en').voice;

describe('sttErrorMessage', () => {
  it('keeps the generic copy for non-API failures', () => {
    expect(sttErrorMessage(new Error('boom'), voice)).toBe(voice.sttFailed);
    expect(sttErrorMessage(undefined, voice)).toBe(voice.sttFailed);
  });

  it('reports network failures as connectivity problems', () => {
    const error = new OctopApiError(0, 'NETWORK_ERROR', 'request timed out');
    expect(sttErrorMessage(error, voice)).toBe(voice.sttNetworkFailed);
  });

  it('names the rejected audio format', () => {
    const error = new OctopApiError(400, 'VOICE_KIND_UNSUPPORTED', 'Unsupported voice provider.', {
      mime: 'audio/mpeg',
    });
    expect(sttErrorMessage(error, voice)).toBe(voice.sttFormatUnsupported('audio/mpeg'));
  });

  it('falls back to an unsupported-provider message without a MIME detail', () => {
    const error = new OctopApiError(400, 'VOICE_KIND_UNSUPPORTED', 'Unsupported voice provider.');
    expect(sttErrorMessage(error, voice)).toBe(voice.sttProviderUnsupported);
  });

  it('explains a missing or disabled server provider', () => {
    expect(
      sttErrorMessage(new OctopApiError(400, 'VOICE_PROVIDER_DISABLED', 'disabled'), voice),
    ).toBe(voice.sttProviderUnavailable);
    expect(sttErrorMessage(new OctopApiError(404, 'NOT_FOUND', 'Not found.'), voice)).toBe(
      voice.sttProviderUnavailable,
    );
  });

  it('surfaces the server message and status for other errors', () => {
    const error = new OctopApiError(500, 'INTERNAL_ERROR', 'Internal server error.');
    expect(sttErrorMessage(error, voice)).toBe(
      voice.sttServerFailed('Internal server error (HTTP 500)'),
    );
  });

  it('does not repeat the status when the message is only the status', () => {
    const error = new OctopApiError(502, 'HTTP_ERROR', 'HTTP 502');
    expect(sttErrorMessage(error, voice)).toBe(voice.sttServerFailed('HTTP 502'));
  });

  it('uses the code when the server sent no message', () => {
    const error = new OctopApiError(0, 'ABORTED', '');
    expect(sttErrorMessage(error, voice)).toBe(voice.sttServerFailed('ABORTED'));
  });

  it('localizes through the active dictionary', () => {
    const zh = dictFor('zh').voice;
    const error = new OctopApiError(500, 'INTERNAL_ERROR', '服务器内部错误。');
    expect(sttErrorMessage(error, zh)).toBe('语音识别失败：服务器内部错误 (HTTP 500)');
  });
});
