import { fetch as expoFetch } from 'expo/fetch';

import type { FetchLike } from '@/core/api/http';

/**
 * Fetch whose response body can be read while it is still arriving
 * (the only place `expo/fetch` is imported). React Native's built-in
 * fetch resolves only once the whole body has loaded, which turns a long
 * SSE stream into one late burst; `expo/fetch` ships with the `expo`
 * package and exposes `response.body` as a stream.
 */
export const streamingFetch: FetchLike = (url, init) => expoFetch(url, init);
