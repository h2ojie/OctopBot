import type { FetchLike } from '@/core/api/http';

/** Browsers stream `response.body` natively; `expo/fetch` has no web transport. */
export const streamingFetch: FetchLike = (url, init) => fetch(url, init);
