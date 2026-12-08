import { HomeRedirect } from '@/features/home-redirect';

/**
 * Unknown links — a bad `octopbot://` path, or a route removed between versions —
 * land on the chat home instead of a dead end: the app is opened from outside,
 * so "go back" has nowhere to go.
 */
export default HomeRedirect;
