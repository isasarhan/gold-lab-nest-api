import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContext {
  requestId: string;
  method?: string;
  route?: string;
  userId?: string;
  userRole?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const runWithContext = <T>(context: RequestContext, fn: () => T): T =>
  storage.run(context, fn);

export const getContext = (): RequestContext | undefined => storage.getStore();

/** Merge fields into the current request's context (no-op outside a request). */
export const setContext = (patch: Partial<RequestContext>) => {
  const store = storage.getStore();
  if (store) Object.assign(store, patch);
};
