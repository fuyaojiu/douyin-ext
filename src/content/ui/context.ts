import { createContext } from 'preact';
import { useContext, useEffect, useReducer } from 'preact/hooks';
import type { AppDeps } from '../deps';

export const DepsContext = createContext<AppDeps | null>(null);

export function useDeps(): AppDeps {
  const deps = useContext(DepsContext);
  if (!deps) throw new Error('DepsContext missing');
  return deps;
}

// 订阅 runner / job 的变化，变化时重新渲染
export function useSubscribe(subscribe: (fn: () => void) => () => void) {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(() => force(undefined)), [subscribe]);
}
