"use client";
// 카카오맵 JavaScript SDK 를 한 번만 불러옵니다. 브라우저에 보내는 키는 JavaScript 키뿐이며,
// 카카오 개발자 콘솔에 등록한 도메인에서만 동작합니다. (REST 키는 서버에만 있음)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Kakao = any;

let loading: Promise<Kakao> | null = null;

export function loadKakaoMaps(appKey: string): Promise<Kakao> {
  if (!appKey) return Promise.reject(new Error("NO_KEY"));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const w = window as unknown as { kakao?: Kakao };
    const done = () => w.kakao.maps.load(() => resolve(w.kakao));
    if (w.kakao?.maps) return done();
    const s = document.createElement("script");
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false&libraries=clusterer`;
    s.async = true;
    s.onload = () => (w.kakao?.maps ? done() : reject(new Error("SDK_INVALID")));
    s.onerror = () => {
      loading = null;
      reject(new Error("SDK_LOAD_FAILED"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function mapErrorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m === "NO_KEY") return "카카오 JavaScript 키가 설정되지 않았습니다. .env.local 의 NEXT_PUBLIC_KAKAO_JS_KEY 를 넣고 서버를 다시 켜 주세요.";
  return "카카오 지도를 불러오지 못했습니다. JavaScript 키, 카카오 개발자 콘솔의 Web 도메인 등록, 카카오맵 사용 설정을 확인해 주세요.";
}
