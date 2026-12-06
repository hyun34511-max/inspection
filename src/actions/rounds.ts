"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/supabase/server";
import { ROUND_COOKIE } from "@/lib/rounds/current";
import { missingChecklistSchema, readChecklist } from "@/lib/checklist/load";

const COOKIE_OPTS = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 365 };

export type CreateRoundState = { error?: string; ok?: boolean; at?: number };

export async function createRound(_prev: CreateRoundState, form: FormData): Promise<CreateRoundState> {
  const name = String(form.get("name") ?? "").trim();
  const start = String(form.get("start_date") ?? "") || null;
  const end = String(form.get("end_date") ?? "") || null;
  if (!name) return { error: "회차 이름을 입력하세요." };
  if (name.length > 100) return { error: "회차 이름은 100자 이내로 입력하세요." };
  if (start && end && start > end) return { error: "종료일이 시작일보다 빠릅니다." };

  const { data, error } = await db()
    .from("rounds")
    .insert({ name, start_date: start, end_date: end })
    .select("id")
    .single();
  if (error) return { error: `회차를 만들지 못했습니다: ${error.message}` };

  // 새로 만든 회차를 바로 선택
  (await cookies()).set(ROUND_COOKIE, data.id, COOKIE_OPTS);
  revalidatePath("/", "layout");
  return { ok: true, at: Date.now() };
}

export async function selectRound(roundId: string) {
  const { data } = await db().from("rounds").select("id").eq("id", roundId).maybeSingle();
  if (!data) return;
  (await cookies()).set(ROUND_COOKIE, roundId, COOKIE_OPTS);
  revalidatePath("/", "layout");
}

export async function deleteRound(roundId: string): Promise<{ error: string } | { ok: true; warning?: string }> {
  if (typeof roundId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(roundId)) {
    return { error: "삭제할 회차를 다시 선택해 주세요." };
  }

  const supa = db();
  const { data: round, error: lookupError } = await supa.from("rounds").select("id, locked").eq("id", roundId).maybeSingle();
  if (lookupError) return { error: "회차를 확인하지 못했어요. 다시 시도해 주세요." };
  if (!round) return { error: "이미 삭제되었거나 없는 회차예요." };
  if (round.locked) return { error: "잠긴 회차는 삭제할 수 없어요." };

  const files: Record<"photos" | "uploads", string[]> = { photos: [], uploads: [] };
  const pageSize = 500;
  const more = { photos: true, uploads: true };
  const belongsToRound = (path: string | null): path is string => Boolean(path?.startsWith(`${round.id}/`));
  const checklist = await readChecklist(round.id);
  if (checklist.error && !missingChecklistSchema(checklist.error)) return { error: "점검표 파일을 확인하지 못했어요. 회차는 삭제하지 않았어요." };
  if (checklist.path?.startsWith(`${round.id}/checklist/`)) files.uploads.push(checklist.path);
  type FilePage<Row> = { data: Row[] | null; error: unknown } | null;
  // 참조가 연쇄 삭제되기 전에 이 회차의 파일 경로를 수집합니다.
  for (let offset = 0; more.photos || more.uploads; offset += pageSize) {
    const pages: [FilePage<{ storage_path: string }>, FilePage<{ file_path: string | null }>] = await Promise.all([
      more.photos ? supa.from("result_photos").select("storage_path, inspection_results!inner(round_targets!inner(round_id))")
        .eq("inspection_results.round_targets.round_id", round.id).order("id").range(offset, offset + pageSize - 1) : null,
      more.uploads ? supa.from("upload_batches").select("file_path").eq("round_id", round.id).order("id").range(offset, offset + pageSize - 1) : null,
    ]);
    const [photos, uploads] = pages;
    if (photos?.error || uploads?.error) return { error: "첨부 파일을 확인하지 못했어요. 회차는 삭제하지 않았어요." };
    const photoRows = photos?.data ?? [];
    const uploadRows = uploads?.data ?? [];
    files.photos.push(...photoRows.map((row) => row.storage_path).filter(belongsToRound));
    files.uploads.push(...uploadRows.map((row) => row.file_path).filter(belongsToRound));
    more.photos = photoRows.length === pageSize;
    more.uploads = uploadRows.length === pageSize;
  }

  // 회차가 삭제되면 점검지·결과·사진 기록·방문 계획도 함께 삭제됩니다.
  const { data: deleted, error } = await supa.from("rounds").delete().eq("id", round.id).eq("locked", false).select("id").maybeSingle();
  if (error || !deleted) return { error: "회차를 삭제하지 못했어요. 잠금 상태를 확인하고 다시 시도해 주세요." };

  async function removeFiles(bucket: keyof typeof files) {
    const paths = [...new Set(files[bucket])];
    let ok = true;
    for (let offset = 0; offset < paths.length; offset += 100) {
      try {
        const { error: fileError } = await supa.storage.from(bucket).remove(paths.slice(offset, offset + 100));
        if (fileError) ok = false;
      } catch {
        ok = false;
      }
    }
    return ok;
  }
  const cleaned = await Promise.all([removeFiles("photos"), removeFiles("uploads")]);
  const store = await cookies();
  if (store.get(ROUND_COOKIE)?.value === round.id) store.delete(ROUND_COOKIE);
  revalidatePath("/", "layout");
  return cleaned.every(Boolean) ? { ok: true } : { ok: true, warning: "회차는 삭제했지만 일부 첨부 파일을 정리하지 못했어요." };
}
