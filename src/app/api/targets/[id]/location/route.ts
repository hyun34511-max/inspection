import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// 주소 오류 건의 위치를 지도에서 직접 찍어 지정 (geocode_status = manual)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!rateLimit(`loc:${clientIp(req)}`, 120, 60_000)) return NextResponse.json({ error: "요청이 너무 많습니다." }, { status: 429 });
  const { id } = await params;
  const { lat, lng } = (await req.json().catch(() => ({}))) as { lat?: number; lng?: number };
  // 대한민국 범위 밖의 좌표는 받지 않음
  if (typeof lat !== "number" || typeof lng !== "number" || !(lat > 32 && lat < 39.5) || !(lng > 123 && lng < 132.5)) {
    return NextResponse.json({ error: "지도 위의 위치를 다시 찍어 주세요." }, { status: 400 });
  }
  const { data, error } = await db()
    .from("round_targets")
    .update({ lat, lng, geocode_status: "manual", geocode_message: "지도에서 직접 지정", updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  if (!data) return NextResponse.json({ error: "점검지를 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
