import { useSyncExternalStore } from 'react';

/** Phones (and very narrow windows). Matches Tailwind's `max-md` (below 768px). */
export const MOBILE_QUERY = '(max-width: 767px)';

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const snapshot = () => window.matchMedia(MOBILE_QUERY).matches;

export function useIsMobile() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
