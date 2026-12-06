import { db } from "@/lib/supabase/server";
import { getCurrentRound } from "@/lib/rounds/current";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { MAX_TEMPLATE_BYTES, parseChecklist } from "@/lib/checklist/hwpx";
import { missingChecklistSchema, readChecklist } from "@/lib/checklist/load";

export const runtime = "nodejs";
const fail = (error: string, status = 400) => Response.json({ error }, { status });
const notReady = () => fail("점검표 기능을 사용하려면 Supabase에서 0005 마이그레이션을 먼저 실행해 주세요.", 503);

export async function POST(req: Request) {
  if (!rateLimit(`checklist:${clientIp(req)}`, 20, 60_000)) return fail("요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", 429);
  const round = await getCurrentRound().catch(() => null);
  if (!round) return fail("점검 회차가 없어요.", 404);
  if (round.locked) return fail("잠긴 회차의 양식은 바꿀 수 없어요.", 409);
  if (Number(req.headers.get("content-length")) > MAX_TEMPLATE_BYTES + 65536) return fail("점검표 양식은 10MB까지 올릴 수 있어요.", 413);
  const form = await req.formData().catch(() => null);
  if (form?.get("roundId") !== round.id) return fail("선택한 회차가 바뀌었어요. 화면을 다시 열어 주세요.", 409);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return fail("양식 파일을 골라 주세요.");
  if (/\.hwp$/i.test(file.name)) return fail("한글에서 HWPX로 저장해 올려 주세요.");
  if (!/\.hwpx$/i.test(file.name)) return fail("HWPX 파일만 올릴 수 있어요.");
  if (file.size > MAX_TEMPLATE_BYTES) return fail("점검표 양식은 10MB까지 올릴 수 있어요.", 413);

  const previous = await readChecklist(round.id);
  if (missingChecklistSchema(previous.error)) return notReady();
  if (previous.error) return fail("기존 양식을 확인하지 못했어요. 다시 시도해 주세요.", 500);
  if ((form?.get("version") || null) !== (previous.template?.version ?? null)) return fail("다른 곳에서 양식이 바뀌었어요. 화면을 다시 열어 주세요.", 409);

  const bytes = new Uint8Array(await file.arrayBuffer());
  let spec;
  try { spec = parseChecklist(bytes); }
  catch (e) { return fail(e instanceof Error ? e.message : "점검표 양식을 읽지 못했어요."); }

  const version = `${crypto.randomUUID()}.hwpx`;
  const path = `${round.id}/checklist/${version}`;
  const fileName = file.name.slice(0, 200);
  const supa = db();
  const bucket = supa.storage.from("uploads");
  const { error: storageError } = await bucket.upload(path, Buffer.from(bytes), { contentType: "application/hwp+zip", upsert: false });
  if (storageError) return fail("양식 파일을 저장하지 못했어요.", 500);
  const table = supa.from("checklist_templates");
  const values = { file_name: fileName, file_path: path, spec };
  const { data, error } = await (previous.path
    ? table.update(values).eq("round_id", round.id).eq("file_path", previous.path)
    : table.insert({ ...values, round_id: round.id })).select("round_id").maybeSingle();
  if (error || !data) {
    await bucket.remove([path]);
    return missingChecklistSchema(error) ? notReady() : fail("양식을 저장하지 못했어요. 회차 잠금 또는 다른 곳에서 바꾼 양식이 있는지 확인해 주세요.", 409);
  }
  if (previous.path?.startsWith(`${round.id}/checklist/`)) await bucket.remove([previous.path]);
  return Response.json({ fileName, version, spec }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  if (!rateLimit(`checklist:${clientIp(req)}`, 20, 60_000)) return fail("요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", 429);
  const round = await getCurrentRound().catch(() => null);
  if (!round) return fail("점검 회차가 없어요.", 404);
  if (round.locked) return fail("잠긴 회차의 양식은 삭제할 수 없어요.", 409);
  const body = await req.json().catch(() => null) as { roundId?: string; version?: string } | null;
  if (body?.roundId !== round.id) return fail("선택한 회차가 바뀌었어요. 화면을 다시 열어 주세요.", 409);

  const previous = await readChecklist(round.id);
  if (missingChecklistSchema(previous.error)) return notReady();
  if (previous.error) return fail("기존 양식을 확인하지 못했어요. 다시 시도해 주세요.", 500);
  if (!previous.path || !previous.template) return fail("삭제할 점검표 양식이 없어요.", 404);
  if ((body.version || null) !== previous.template.version) return fail("다른 곳에서 양식이 바뀌었어요. 화면을 다시 열어 주세요.", 409);

  const supa = db();
  const { data, error } = await supa.from("checklist_templates").delete().eq("round_id", round.id).eq("file_path", previous.path).select("round_id").maybeSingle();
  if (error || !data) return missingChecklistSchema(error) ? notReady() : fail("양식을 삭제하지 못했어요. 회차 잠금 또는 다른 곳에서 바꾼 양식이 있는지 확인해 주세요.", 409);
  if (previous.path.startsWith(`${round.id}/checklist/`)) await supa.storage.from("uploads").remove([previous.path]);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const round = await getCurrentRound().catch(() => null);
  if (!round) return fail("점검 회차가 없어요.", 404);
  const { template, path, error } = await readChecklist(round.id);
  if (error && !missingChecklistSchema(error)) return fail("점검표 양식을 확인하지 못했어요.", 500);
  if (!path || !template) return fail("이 회차에 올린 점검표 양식이 없어요.", 404);
  if (new URL(req.url).searchParams.get("version") !== template.version) return fail("양식이 바뀌었어요. 결과 다운로드를 다시 눌러 주세요.", 409);
  const result = await db().storage.from("uploads").download(path);
  if (!result.data || result.error) return fail("양식 파일을 읽지 못했어요.", 502);
  return new Response(result.data, { headers: { "Content-Type": "application/hwp+zip", "Cache-Control": "private, no-store" } });
}
