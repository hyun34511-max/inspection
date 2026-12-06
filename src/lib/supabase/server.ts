import "server-only";
import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/server-env";

// 로그인 기능이 없으므로 DB 는 서버에서만 service_role 키로 접근합니다.
// 브라우저는 이 클라이언트를 직접 쓰지 못하고, 서버 액션·API 를 거칩니다.
export function db() {
  return createClient(serverEnv.supabaseUrl(), serverEnv.supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// DB 연결과 스키마 실행 여부 확인
export async function checkDb(): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { error } = await db().from("rounds").select("id", { head: true, count: "exact" });
    if (error) return { ok: false, message: `DB 조회 실패: ${error.message} (0001_init.sql 실행 여부를 확인하세요)` };
    return { ok: true };
  } catch (e) {
    return { ok: false, message: `DB 연결 실패: ${e instanceof Error ? e.message : String(e)}` };
  }
}
