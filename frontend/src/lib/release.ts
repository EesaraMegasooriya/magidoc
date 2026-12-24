/** MagiDoc version shown in the app (About page, account menu). */
export const APP_VERSION = '2.0';

/**
 * When v2 went live. Accounts created before this used v1, so they get the one-time "v1 → v2" upgrade animation;
 * newer accounts never saw v1 and skip it. Update this to the deploy date when releasing.
 */
export const V2_RELEASED_AT = '2026-12-24T08:06:00Z';

export const V2_INTRO_KEY = 'magidoc-v2-intro';

/** Whether to auto-play the upgrade animation for this account in this browser. */
export function shouldShowV2Intro(accountCreatedAt: string | null | undefined, alreadySeen: boolean): boolean {
  if (alreadySeen) return false;
  // Unknown age (e.g. the sign-up response, before /users/me refreshes it): wait rather than guess.
  if (!accountCreatedAt) return false;
  const created = Date.parse(accountCreatedAt);
  return !Number.isNaN(created) && created < Date.parse(V2_RELEASED_AT);
}

export function v2IntroSeen(): boolean {
  try {
    return localStorage.getItem(V2_INTRO_KEY) === 'seen';
  } catch {
    return true; // storage blocked: don't replay it on every page load
  }
}

export function markV2IntroSeen() {
  try {
    localStorage.setItem(V2_INTRO_KEY, 'seen');
  } catch {
    /* storage unavailable */
  }
}
