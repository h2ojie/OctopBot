import { OctopApiError } from '@/core/api/errors';
import type { Dict } from '@/i18n/strings';

/**
 * Turns a failed `POST /api/voice/stt` into the message the composer shows.
 *
 * Known Octop error codes get plain copy; anything else keeps the server's
 * own message and HTTP status so a misconfigured provider can be diagnosed
 * from the device instead of collapsing into one generic line.
 */
export function sttErrorMessage(cause: unknown, voice: Dict['voice']): string {
  if (!(cause instanceof OctopApiError)) {
    return voice.sttFailed;
  }
  switch (cause.code) {
    case 'NETWORK_ERROR':
      return voice.sttNetworkFailed;
    case 'VOICE_KIND_UNSUPPORTED': {
      const mime = cause.details?.mime;
      return typeof mime === 'string' && mime
        ? voice.sttFormatUnsupported(mime)
        : voice.sttProviderUnsupported;
    }
    case 'VOICE_PROVIDER_DISABLED':
    case 'NOT_FOUND':
      return voice.sttProviderUnavailable;
    default:
      return voice.sttServerFailed(errorDetail(cause));
  }
}

function errorDetail(error: OctopApiError): string {
  // Drop a closing full stop so the status suffix reads cleanly.
  const message = error.message.trim().replace(/[。.]$/, '');
  const status = error.status > 0 ? `HTTP ${String(error.status)}` : '';
  if (!message || message === status) {
    return status || error.code;
  }
  return status ? `${message} (${status})` : message;
}
