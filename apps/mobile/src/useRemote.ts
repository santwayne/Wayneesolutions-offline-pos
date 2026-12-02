import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

export type RemoteState = 'loading' | 'connected' | 'unreachable' | 'auth';

/** Fetch on demand (and optionally poll while the screen is open). Results live in memory only. */
export function useRemote<T>(fn: () => Promise<T>, deps: unknown[], pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [state, setState] = useState<RemoteState>('loading');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const live = useRef(true);

  const load = useCallback(async () => {
    try {
      const d = await fn();
      if (!live.current) return;
      setData(d);
      setState('connected');
      setUpdatedAt(new Date());
    } catch (e) {
      if (!live.current) return;
      setState(e instanceof ApiError && e.status === 401 ? 'auth' : 'unreachable');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    live.current = true;
    setState('loading');
    load();
    const t = pollMs ? setInterval(load, pollMs) : null;
    return () => {
      live.current = false;
      if (t) clearInterval(t);
    };
  }, [load, pollMs]);

  return { data, state, updatedAt, reload: load };
}
