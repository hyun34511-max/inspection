import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { geocodeCounts } from "@/lib/geocode/service";

export const runtime = "nodejs";

// 회차의 주소 오류(변환 실패·후보 여러 개) 목록
export async function GET(req: Request) {
  const roundId = new URL(req.url).searchParams.get("roundId");
  if (!roundId) return NextResponse.json({ error: "회차가 없습니다." }, { status: 400 });
  const { data, error } = await db()
    .from("round_targets")
    .select("id, row_no, name, address_raw, address_alt, geocode_status, geocode_message, geocode_candidates")
    .eq("round_id", roundId)
    .in("geocode_status", ["failed", "multiple"])
    .order("row_no")
    .limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // 지도에서 위치를 찍을 때 처음 보여 줄 곳: 이 회차에서 위치를 아는 점검지들의 가운데
  const { data: pts } = await db().from("round_targets").select("lat, lng").eq("round_id", roundId).not("lat", "is", null).limit(2000);
  const center = pts && pts.length
    ? { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length }
    : null;
  return NextResponse.json({ issues: data ?? [], counts: await geocodeCounts(roundId), center });
}
