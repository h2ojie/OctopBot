import { HomeRedirect } from '@/features/home-redirect';

/**
 * Landing route for the dev-only session seed deep link
 * (octopbot://dev-session?…) — auth seeding happens in AuthProvider;
 * this route only absorbs the navigation and lands on the tabs.
 */
export default HomeRedirect;
