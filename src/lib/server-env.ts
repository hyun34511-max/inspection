import "server-only";
// 서버 전용 비밀 값. 이 파일을 클라이언트 컴포넌트에서 import 하면 빌드가 실패합니다.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경변수 ${name} 가 설정되지 않았습니다. .env.local 을 확인하세요.`);
  return value;
}

export const serverEnv = {
  supabaseUrl: () => required("SUPABASE_URL"),
  supabaseServiceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  kakaoRestKey: () => required("KAKAO_REST_KEY"),
};

export function isDbConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
