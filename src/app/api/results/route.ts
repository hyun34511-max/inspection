import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_TEXT } from "@/lib/results/rules";
import { stampAnswers } from "@/lib/checklist/hwpx";
import { missingChecklistSchema, readChecklist } from "@/lib/checklist/load";

export const runtime = "nodejs";

const STATUSES = ["done", "incomplete", "on_hold"] as const;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const text = (v: FormDataEntryValue | null, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// 점검 결과 저장: 상태·결과·점검표·사진. 점검일자는 저장 시각으로 서버가 기록합니다.
// 결과는 회차별 대상지(round_targets)에 붙으므로 다른 회차에 영향이 없습니다.
export async function POST(req: Request) {
  if (!rateLimit(`result:${clientIp(req)}`, 60, 60_000)) return fail("요청이 너무 많습니다. 잠시 후 다시 시도하세요.", 429);
  const form = await req.formData().catch(() => null);
  if (!form) return fail("요청 형식이 올바르지 않습니다.");
  const targetId = text(form.get("targetId"), 100);
  const status = text(form.get("status"), 20) as (typeof STATUSES)[number];
  if (!targetId) return fail("대상지를 고르세요.");
  if (!STATUSES.includes(status)) return fail("점검 상태를 고르세요.");
  const keep = JSON.parse(text(form.get("keep"), 5000) || "[]") as string[];
  const dims = JSON.parse(text(form.get("dims"), 5000) || "[]") as { w: number; h: number }[];
  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  for (const f of files) {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return fail("사진은 JPG, PNG, WEBP 만 올릴 수 있습니다.");
    if (f.size > MAX_PHOTO_BYTES) return fail("사진 한 장이 너무 큽니다.");
  }

  const supa = db();
  const { data: target } = await supa.from("round_targets").select("id, round_id").eq("id", targetId).maybeSingle();
  if (!target) return fail("대상지를 찾을 수 없습니다.", 404);
  const rawChecklist = form.get("checklist");
  let checklistFields: { checklist?: ReturnType<typeof stampAnswers> } = {};
  if (rawChecklist !== null) {
    if (typeof rawChecklist !== "string" || rawChecklist.length > 1_200_000) return fail("점검표 내용이 너무 길거나 올바르지 않아요.");
    const { template, error } = await readChecklist(target.round_id);
    if (missingChecklistSchema(error)) return fail("점검표 저장 설정이 아직 적용되지 않았어요.", 503);
    if (error) return fail("점검표 양식을 확인하지 못했어요.", 500);
    if (!template || template.version !== form.get("checklistVersion")) return fail("점검표 양식이 바뀌었어요. 다시 열어 확인해 주세요.", 409);
    try { checklistFields = { checklist: stampAnswers(template.spec, JSON.parse(rawChecklist)) }; }
    catch { return fail("점검표 내용을 읽지 못했어요."); }
  }
  const { data: prev } = await supa.from("inspection_results").select("id, result_photos(id, storage_path)").eq("round_target_id", targetId).maybeSingle();
  const oldPhotos = (prev?.result_photos ?? []) as { id: string; storage_path: string }[];
  const kept = oldPhotos.filter((p) => keep.includes(p.id));
  if (kept.length + files.length > MAX_PHOTOS) return fail(`사진은 대상지당 ${MAX_PHOTOS}장까지입니다.`);

  const now = new Date().toISOString();
  // 새 입력 화면에서 빠진 특이사항은 기존 기록을 덮어쓰지 않습니다.
  const note = form.get("note");
  const { data: result, error } = await supa
    .from("inspection_results")
    .upsert(
      { round_target_id: targetId, status, result_text: text(form.get("resultText"), MAX_TEXT) || null, inspected_at: now, updated_at: now, ...(typeof note === "string" ? { note: text(note, MAX_TEXT) || null } : {}), ...checklistFields },
      { onConflict: "round_target_id" },
    )
    .select("id, inspected_at")
    .single();
  if (error || !result) return fail(error?.message.includes("잠긴") ? "잠긴 회차라 수정할 수 없습니다." : `저장 실패: ${error?.message}`, 409);

  // 지운 사진 정리
  const removed = oldPhotos.filter((p) => !keep.includes(p.id));
  if (removed.length) {
    await supa.storage.from("photos").remove(removed.map((p) => p.storage_path));
    await supa.from("result_photos").delete().in("id", removed.map((p) => p.id));
  }
  // 새 사진 저장 (Storage 'photos' 비공개 버킷)
  let order = kept.length;
  for (const [i, f] of files.entries()) {
    const path = `${target.round_id}/${targetId}/${crypto.randomUUID()}.${f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg"}`;
    const { error: sErr } = await supa.storage.from("photos").upload(path, Buffer.from(await f.arrayBuffer()), { contentType: f.type, upsert: false });
    if (sErr) return fail(`사진 저장 실패: ${sErr.message}`, 500);
    const { error: pErr } = await supa.from("result_photos").insert({ result_id: result.id, storage_path: path, width: dims[i]?.w ?? null, height: dims[i]?.h ?? null, sort_order: order++ });
    if (pErr) {
      await supa.storage.from("photos").remove([path]);
      return fail(`사진 기록 실패: ${pErr.message}`, 500);
    }
  }
  return NextResponse.json({ ok: true, inspectedAt: result.inspected_at });
}
