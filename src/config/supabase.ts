import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let adminClient: SupabaseClient | null = null;

/**
 * service_role 권한의 Supabase 클라이언트.
 * SUPABASE_SECRET_KEY 는 server/ 에서만 사용한다 (client/ 노출 금지).
 * 처음 호출될 때 생성하므로, 환경 변수가 없어도 /health 같은 라우트는 동작한다.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (adminClient) {
    return adminClient;
  }

  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set (see server/.env.example)');
  }

  adminClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return adminClient;
}

/** 테스트에서 목(mock) 클라이언트를 주입하거나 초기화할 때 사용한다. */
export function setSupabaseAdminForTesting(client: SupabaseClient | null): void {
  adminClient = client;
}
