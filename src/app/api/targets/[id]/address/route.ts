import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { geocodeTarget } from "@/lib/geocode/service";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// 주소를 고쳐 다시 변환. 원본 엑셀 행(raw_data)은 바꾸지 않고, 고친 주소는 address_raw 에 기록합니다.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!rateLimit(`fix:${clientIp(req)}`, 60, 60_000)) return NextResponse.json({ error: "요청이 너무 많습니다." }, { status: 429 });
  const { id } = await params;
  const { address } = (await req.json().catch(() => ({}))) as { address?: string };
  const fixed = (address ?? "").trim();
  if (!fixed) return NextResponse.json({ error: "주소를 입력하세요." }, { status: 400 });
  if (fixed.length > 300) return NextResponse.json({ error: "주소가 너무 깁니다." }, { status: 400 });

  const supa = db();
  const { data: t } = await supa.from("round_targets").select("id, address_raw, address_alt").eq("id", id).maybeSingle();
  if (!t) return NextResponse.json({ error: "점검지를 찾을 수 없습니다." }, { status: 404 });
  const { error } = await supa.from("round_targets").update({ address_raw: fixed }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  try {
    const status = await geocodeTarget({ ...t, address_raw: fixed }, fixed);
    const { data } = await supa.from("round_targets").select("geocode_status, geocode_message, geocode_candidates, address_raw").eq("id", id).single();
    return NextResponse.json({ status, target: data });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
