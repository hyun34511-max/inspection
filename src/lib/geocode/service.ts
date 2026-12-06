import "server-only";
import { cache } from "react";
import { db } from "@/lib/supabase/server";
import { geocode, type GeocodeResult, type KakaoFetch, kakaoFetch } from "./kakao";

type TargetRow = { id: string; address_raw: string | null; address_alt: string | null };

// 캐시를 먼저 보고, 없으면 카카오에 묻습니다. 성공한 결과만 캐시합니다.
async function geocodeCached(address: string, fetcher: KakaoFetch): Promise<GeocodeResult> {
  const supa = db();
  const { cleanAddress } = await import("./clean");
  const clean = cleanAddress(address);
  if (clean) {
    const { data } = await supa.from("geocode_cache").select("lat, lng, result").eq("address_clean", clean).maybeSingle();
    if (data && data.lat != null && data.lng != null) {
      return { status: "success", clean, lat: data.lat, lng: data.lng, label: (data.result as { label?: string })?.label ?? clean };
    }
  }
  const r = await geocode(address, fetcher);
  if (r.status === "success") {
    await supa.from("geocode_cache").upsert({ address_clean: clean, lat: r.lat, lng: r.lng, result: { label: r.label }, updated_at: new Date().toISOString() });
  }
  return r;
}

// 대상지 한 곳 변환: 주 주소 → (실패 시) 보조 주소
export async function geocodeTarget(t: TargetRow, overrideAddress?: string, fetcher: KakaoFetch = kakaoFetch) {
  const primary = overrideAddress ?? t.address_raw ?? "";
  let r = await geocodeCached(primary, fetcher);
  if (r.status === "failed" && !overrideAddress && t.address_alt) {
    const alt = await geocodeCached(t.address_alt, fetcher);
    if (alt.status !== "failed") r = { ...alt, message: `보조 주소(${t.address_alt})로 찾음` } as GeocodeResult;
  }
  const patch =
    r.status === "success"
      ? { geocode_status: "success", lat: r.lat, lng: r.lng, address_clean: r.clean, geocode_candidates: null, geocode_message: r.message ?? null }
      : r.status === "multiple"
        ? { geocode_status: "multiple", lat: null, lng: null, address_clean: r.clean, geocode_candidates: r.candidates, geocode_message: r.message }
        : { geocode_status: "failed", lat: null, lng: null, address_clean: r.clean, geocode_candidates: null, geocode_message: r.message };
  const { error } = await db().from("round_targets").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", t.id);
  if (error) throw new Error(`좌표 저장 실패: ${error.message}`);
  return patch.geocode_status;
}

const statuses = ["pending", "success", "multiple", "failed", "manual", "none"] as const;

async function countGeocodeStatus(roundId: string, status: (typeof statuses)[number]) {
  const { count } = await db().from("round_targets").select("id", { count: "exact", head: true }).eq("round_id", roundId).eq("geocode_status", status);
  return count ?? 0;
}

export const getGeocodeCount = cache(countGeocodeStatus);

export async function geocodeCounts(roundId: string) {
  const entries = await Promise.all(
    statuses.map(async (status) => [status, await countGeocodeStatus(roundId, status)] as const),
  );
  return Object.fromEntries(entries) as Record<(typeof statuses)[number], number>;
}
