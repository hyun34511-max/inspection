import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";

export const runtime = "nodejs";
type Cand = { label: string; lat: number; lng: number };

// 위치 후보 중 하나를 사용자가 확정 (geocode_status = manual)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { index } = (await req.json().catch(() => ({}))) as { index?: number };
  const supa = db();
  const { data: t } = await supa.from("round_targets").select("geocode_candidates").eq("id", id).maybeSingle();
  const cands = (t?.geocode_candidates ?? []) as Cand[];
  const c = typeof index === "number" ? cands[index] : undefined;
  if (!c) return NextResponse.json({ error: "후보를 찾을 수 없습니다." }, { status: 400 });
  const { error } = await supa
    .from("round_targets")
    .update({ lat: c.lat, lng: c.lng, geocode_status: "manual", geocode_message: `후보 선택: ${c.label}`, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 409 });
  return NextResponse.json({ ok: true });
}
