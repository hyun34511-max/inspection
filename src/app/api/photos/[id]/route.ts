import { db } from "@/lib/supabase/server";

export const runtime = "nodejs";

// 비공개 버킷의 사진을 서버가 대신 읽어 보여 줌 (브라우저에 저장소 키를 주지 않음)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supa = db();
  const { data: p } = await supa.from("result_photos").select("storage_path").eq("id", id).maybeSingle();
  if (!p) return new Response("없음", { status: 404 });
  const { data, error } = await supa.storage.from("photos").download(p.storage_path);
  if (error || !data) return new Response("사진을 읽지 못했습니다.", { status: 502 });
  return new Response(data, { headers: { "Content-Type": data.type || "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
