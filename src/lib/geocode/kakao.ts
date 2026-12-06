import "server-only";
import { serverEnv } from "@/lib/server-env";
import { cleanAddress, fallbackForms } from "./clean";

// 카카오 로컬 API (REST 키는 서버에서만 사용)
// 문서: https://developers.kakao.com/docs/latest/ko/local/dev-guide

export type Candidate = { label: string; lat: number; lng: number };
export type GeocodeResult =
  | { status: "success"; clean: string; lat: number; lng: number; label: string; message?: string }
  | { status: "multiple"; clean: string; candidates: Candidate[]; message: string }
  | { status: "failed"; clean: string; message: string };

type KakaoDoc = { address_name?: string; road_address_name?: string; place_name?: string; x: string; y: string };

export type KakaoFetch = (path: string, query: string) => Promise<KakaoDoc[]>;

export const kakaoFetch: KakaoFetch = async (path, query) => {
  const base = process.env.KAKAO_API_BASE || "https://dapi.kakao.com"; // 테스트용으로만 바꿈
  const url = `${base}${path}?query=${encodeURIComponent(query)}&size=10`;
  const res = await fetch(url, {
    headers: { Authorization: `KakaoAK ${serverEnv.kakaoRestKey()}` },
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) throw new Error("카카오 REST 키가 올바르지 않거나 로컬 API 사용 설정이 꺼져 있습니다.");
  if (res.status === 429) throw new Error("카카오 API 호출 한도를 넘었습니다. 잠시 후 다시 시도하세요.");
  if (!res.ok) throw new Error(`카카오 API 오류 (${res.status})`);
  const body = (await res.json()) as { documents?: KakaoDoc[] };
  return body.documents ?? [];
};

const toCand = (d: KakaoDoc): Candidate => ({
  label: d.place_name ? `${d.place_name} (${d.road_address_name || d.address_name})` : d.road_address_name || d.address_name || "",
  lat: Number(d.y),
  lng: Number(d.x),
});

// 두 좌표 사이 거리(m)
function meters(a: Candidate, b: Candidate) {
  const r = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

function classify(clean: string, docs: KakaoDoc[], via: string): GeocodeResult | null {
  if (docs.length === 0) return null;
  const cands = docs.map(toCand).filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  if (cands.length === 0) return null;
  // 결과가 여러 개여도 모두 50m 안이면 같은 곳으로 봄
  if (cands.every((c) => meters(c, cands[0]) <= 50)) {
    return { status: "success", clean, lat: cands[0].lat, lng: cands[0].lng, label: cands[0].label, message: via || undefined };
  }
  return { status: "multiple", clean, candidates: cands.slice(0, 5), message: `위치 후보가 ${cands.length}곳입니다. 맞는 곳을 고르세요.` };
}

export async function geocode(raw: string, fetcher: KakaoFetch = kakaoFetch): Promise<GeocodeResult> {
  const clean = cleanAddress(raw ?? "");
  if (!clean) return { status: "failed", clean, message: "주소가 비어 있습니다." };

  const first = classify(clean, await fetcher("/v2/local/search/address.json", clean), "");
  if (first) return first;

  for (const f of fallbackForms(clean)) {
    const r = classify(clean, await fetcher("/v2/local/search/address.json", f), `'${f}'(으)로 줄여서 찾음`);
    if (r) return r;
  }

  // 주소 검색으로 못 찾으면 키워드(장소명) 검색. 정확도가 낮으므로 1곳이어도 확인이 필요하다고 표시.
  const kw = await fetcher("/v2/local/search/keyword.json", clean);
  if (kw.length > 0) {
    const cands = kw.map(toCand).slice(0, 5);
    return { status: "multiple", clean, candidates: cands, message: "주소로는 찾지 못해 장소 검색 결과를 보여 줍니다. 맞는 곳을 고르세요." };
  }
  return { status: "failed", clean, message: "주소를 찾지 못했습니다. 주소를 고쳐 다시 변환하세요." };
}
