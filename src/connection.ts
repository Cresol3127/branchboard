import { create } from 'zustand';

/**
 * Whether the browser can reach the network, from `navigator.onLine` and its events. It is a hint
 * (a captive portal still reads as online), so failures keep their own messages; this only drives
 * the "you're offline" popup and pauses background checks.
 */
export const useConnection = create<{ online: boolean; reconnected: boolean }>(() => ({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  reconnected: false,
}));

let timer: ReturnType<typeof setTimeout> | undefined;

export function setOnline(online: boolean) {
  clearTimeout(timer);
  const was = useConnection.getState().online;
  useConnection.setState({ online, reconnected: online && !was });
  if (online && !was)
    timer = setTimeout(() => useConnection.setState({ reconnected: false }), 3500);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setOnline(true));
  window.addEventListener('offline', () => setOnline(false));
}
