// Bridge to OxiCareOS. Only these cross the boundary: URL `embed`, `mode`, `drugs` (medicine names),
// an incoming FLAGSMITH_REFRESH message and an outgoing booking request with an urgency tier.
// Never report text, names or anything else about the person.
import { useEffect } from 'react';
import { useFlagsmith } from '@flagsmith/flagsmith/react';

export type BridgeMode = 'report' | 'medicine' | 'translator';
export type BookingUrgency = 'tier1' | 'tier2' | 'tier3';

export const OXICARE_URL: string = (import.meta.env.VITE_OXICARE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const oxicareOrigin = () => new URL(OXICARE_URL).origin;

export function parseBridgeParams(search: string) {
  const q = new URLSearchParams(search);
  const mode = q.get('mode');
  const drugs = (q.get('drugs') ?? '')
    .split(',')
    // Medicine names only: letters, digits and the punctuation names use.
    .map((d) => d.replace(/[^\p{L}\p{M}\p{N} +./()%-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 20);
  return {
    embed: q.get('embed') === '1',
    mode: (mode === 'medicine' || mode === 'translator' ? mode : 'report') as BridgeMode,
    drugs,
  };
}

export const bridgeParams = () => parseBridgeParams(typeof window === 'undefined' ? '' : window.location.search);
export const isEmbedded = () => typeof window !== 'undefined' && bridgeParams().embed && window.parent !== window;

export function openOxiCareBooking(urgency: BookingUrgency = 'tier2') {
  if (isEmbedded()) window.parent.postMessage({ type: 'OPEN_OXICARE_BOOKING', urgency }, oxicareOrigin());
  else window.location.assign(`${OXICARE_URL}/triage?from=medvi&urgency=${urgency}`);
}

/** Only a refresh request from the embedding OxiCareOS page counts. */
export function isRefreshMessage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, parent: unknown) {
  return event.origin === oxicareOrigin() && event.source === parent && (event.data as { type?: unknown } | null)?.type === 'FLAGSMITH_REFRESH';
}

/** Mount once: re-reads flags the moment OxiCareOS says they changed. */
export function useOxiCareBridge() {
  const flagsmith = useFlagsmith();
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isRefreshMessage(event, window.parent)) return;
      const refresh = () => void flagsmith.getFlags().catch(() => {});
      refresh();
      // Flagsmith can serve the old value for a while after a change, so keep looking.
      for (const ms of [7000, 14000, 20000, 28000]) window.setTimeout(refresh, ms);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [flagsmith]);
}
