/**
 * 테스트용 가짜 Supabase 클라이언트.
 * from(table) / rpc(fn) 체인은 어떤 메서드를 불러도 그대로 이어지고,
 * await 하는 순간 그 테이블(또는 'rpc:함수명')에 쌓아 둔 응답을 순서대로 하나씩 돌려준다.
 * 호출 기록(calls)으로 어떤 조건으로 조회했는지 검사할 수 있다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface FakeResult {
  data: unknown;
  error: { code?: string; message: string } | null;
}

export interface FakeCall {
  target: string;
  steps: Array<{ method: string; args: unknown[] }>;
}

export interface FakeSupabase {
  client: SupabaseClient;
  calls: FakeCall[];
  /** target: 테이블 이름 또는 'rpc:함수명' */
  queue(target: string, ...results: FakeResult[]): void;
  setUser(user: { id: string } | null): void;
  callsTo(target: string): FakeCall[];
}

export const ok = (data: unknown): FakeResult => ({ data, error: null });
export const pgError = (code: string, message = `pg error ${code}`): FakeResult => ({
  data: null,
  error: { code, message },
});

export function createFakeSupabase(): FakeSupabase {
  const queues = new Map<string, FakeResult[]>();
  const calls: FakeCall[] = [];
  let user: { id: string } | null = null;

  const nextResult = (target: string): FakeResult => {
    const result = queues.get(target)?.shift();
    if (!result) {
      throw new Error(`fakeSupabase: no queued result for "${target}"`);
    }
    return result;
  };

  const chain = (target: string, firstStep?: { method: string; args: unknown[] }): unknown => {
    const call: FakeCall = { target, steps: firstStep ? [firstStep] : [] };
    calls.push(call);
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            return (resolve: (v: FakeResult) => unknown, reject: (e: unknown) => unknown) => {
              try {
                return Promise.resolve(nextResult(target)).then(resolve, reject);
              } catch (error) {
                return Promise.reject(error).then(resolve, reject);
              }
            };
          }
          return (...args: unknown[]) => {
            call.steps.push({ method: String(prop), args });
            return proxy;
          };
        },
      },
    );
    return proxy;
  };

  const client = {
    auth: {
      getUser: async () =>
        user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'invalid token' } },
    },
    from: (table: string) => chain(table),
    rpc: (fn: string, args: unknown) => chain(`rpc:${fn}`, { method: 'rpc', args: [args] }),
  };

  return {
    client: client as unknown as SupabaseClient,
    calls,
    queue(target, ...results) {
      const list = queues.get(target) ?? [];
      list.push(...results);
      queues.set(target, list);
    },
    setUser(next) {
      user = next;
    },
    callsTo(target) {
      return calls.filter((c) => c.target === target);
    },
  };
}
