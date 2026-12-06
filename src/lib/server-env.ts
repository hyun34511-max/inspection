import "server-only";
// 서버 전용 비밀 값. 이 파일을 클라이언트 컴포넌트에서 import 하면 빌드가 실패합니다.
// 점검 기록은 브라우저에 두고, 여기서는 주소 좌표 변환에 쓰는 카카오 키만 읽습니다.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경변수 ${name} 가 설정되지 않았습니다. .env.local 을 확인하세요.`);
  return value;
}

export const serverEnv = {
  kakaoRestKey: () => required("KAKAO_REST_KEY"),
};
