import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { geocodeTarget, geocodeCounts } from "@/lib/geocode/service";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const PER_CALL = 10;

// 대기 중인 대상지를 10곳씩 좌표로 변환합니다. 화면이 남은 건이 0이 될 때까지 반복 호출합니다.
export async function POST(req: Request) {
  if (!rateLimit(`geocode:${clientIp(req)}`, 120, 60_000)) {
    return NextResponse.json({ error: "요청이 너무 많습니다. 잠시 후 다시 시도하세요." }, { status: 429 });
  }
  const { roundId } = (await req.json().catch(() => ({}))) as { roundId?: string };
  if (!roundId) return NextResponse.json({ error: "회차가 없습니다." }, { status: 400 });

  const supa = db();
  const { data: round } = await supa.from("rounds").select("locked").eq("id", roundId).maybeSingle();
  if (!round) return NextResponse.json({ error: "회차를 찾을 수 없습니다." }, { status: 404 });
  if (round.locked) return NextResponse.json({ error: "잠긴 회차입니다." }, { status: 409 });

  const { data: pending, error } = await supa
    .from("round_targets")
    .select("id, address_raw, address_alt")
    .eq("round_id", roundId)
    .eq("geocode_status", "pending")
    .order("row_no")
    .limit(PER_CALL);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    for (const t of pending ?? []) await geocodeTarget(t);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e), counts: await geocodeCounts(roundId) }, { status: 502 });
  }
  return NextResponse.json({ processed: pending?.length ?? 0, counts: await geocodeCounts(roundId) });
}
