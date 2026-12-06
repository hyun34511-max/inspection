import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { cleanAddress } from "@/lib/geocode/clean";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const MAX_ROWS = 5000;
const MAX_FILE = 20 * 1024 * 1024;

type Meta = {
  roundId: string;
  sheetName: string;
  headerRow: number;
  headers: string[];
  columnMap: { address: string | null; addressAlt: string | null; name: string | null; key: string | null };
  rows: { rowNo: number; data: Record<string, string> }[];
};

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

export async function POST(req: Request) {
  if (!rateLimit(`upload:${clientIp(req)}`, 20, 60_000)) return fail("요청이 너무 많습니다. 잠시 후 다시 시도하세요.", 429);

  const form = await req.formData();
  const file = form.get("file");
  let meta: Meta;
  try {
    meta = JSON.parse(String(form.get("meta") ?? ""));
  } catch {
    return fail("업로드 정보가 올바르지 않습니다.");
  }
  if (!(file instanceof File)) return fail("파일이 없습니다.");
  if (file.size > MAX_FILE) return fail("파일이 20MB를 넘습니다.");
  // 주소 열은 없어도 됨: 그때는 좌표 변환 없이 목록으로만 점검 (지도·경로 기능만 못 씀)
  if (!meta.columnMap) return fail("업로드 정보가 올바르지 않습니다.");
  if (meta.columnMap.address && !meta.headers?.includes(meta.columnMap.address)) return fail("주소 열을 다시 골라 주세요.");
  if (!Array.isArray(meta.rows) || meta.rows.length === 0) return fail("등록할 행이 없습니다.");
  if (meta.rows.length > MAX_ROWS) return fail(`한 번에 ${MAX_ROWS.toLocaleString()}행까지 올릴 수 있습니다.`);

  const supa = db();
  const { data: round } = await supa.from("rounds").select("id, locked").eq("id", meta.roundId).maybeSingle();
  if (!round) return fail("회차를 찾을 수 없습니다.", 404);
  if (round.locked) return fail("잠긴 회차에는 등록할 수 없습니다.", 409);

  // 1) 업로드 기록
  const { data: batch, error: bErr } = await supa
    .from("upload_batches")
    .insert({
      round_id: meta.roundId,
      file_name: file.name,
      sheet_name: meta.sheetName,
      header_row: meta.headerRow,
      headers: meta.headers,
      column_map: meta.columnMap,
      row_count: meta.rows.length,
    })
    .select("id")
    .single();
  if (bErr) return fail(`업로드 기록 저장 실패: ${bErr.message}`, 500);

  // 2) 원본 파일 보존 (Storage 'uploads' 버킷)
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "";
  const path = `${meta.roundId}/${batch.id}/original${ext.toLowerCase()}`;
  const { error: sErr } = await supa.storage.from("uploads").upload(path, Buffer.from(await file.arrayBuffer()), {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (sErr) {
    await supa.from("upload_batches").delete().eq("id", batch.id);
    return fail(`원본 파일 저장 실패: ${sErr.message}`, 500);
  }
  await supa.from("upload_batches").update({ file_path: path }).eq("id", batch.id);

  // 3) 점검지 마스터(sites) 연결: 관리번호가 있으면 그것, 없으면 정리된 주소
  const { address, addressAlt, name, key } = meta.columnMap;
  const prepared = meta.rows.map((r) => {
    const addr = address ? (r.data[address] ?? "").trim() : "";
    const alt = addressAlt ? (r.data[addressAlt] ?? "").trim() : "";
    const siteKey = (key && r.data[key]?.trim()) || cleanAddress(addr || alt);
    // 점검지명 열을 못 찾으면 그 행의 앞쪽 값 3개를 이어 이름으로 씀 (목록에서 구분할 수 있게)
    const fallback = Object.values(r.data).map((v) => String(v ?? "").trim()).filter(Boolean).slice(0, 3).join(" · ") || null;
    return { r, addr, alt, siteKey, name: name ? r.data[name]?.trim() || fallback : fallback };
  });
  const siteKeys = [...new Set(prepared.map((p) => p.siteKey).filter(Boolean))];
  const siteIdByKey = new Map<string, string>();
  for (let i = 0; i < siteKeys.length; i += 500) {
    const chunk = siteKeys.slice(i, i + 500).map((k) => {
      const p = prepared.find((x) => x.siteKey === k)!;
      return { site_key: k, name: p.name, address: p.addr || p.alt };
    });
    const { data, error } = await supa.from("sites").upsert(chunk, { onConflict: "site_key", ignoreDuplicates: false }).select("id, site_key");
    if (error) return fail(`점검지 마스터 저장 실패: ${error.message}`, 500);
    data?.forEach((s) => siteIdByKey.set(s.site_key, s.id));
  }

  // 4) 회차 점검지 등록 (원본 행 전체를 raw_data 로 보존)
  const targets = prepared.map((p) => ({
    round_id: meta.roundId,
    batch_id: batch.id,
    site_id: p.siteKey ? siteIdByKey.get(p.siteKey) ?? null : null,
    row_no: p.r.rowNo,
    name: p.name,
    address_raw: p.addr || p.alt || null,
    address_alt: p.addr ? p.alt || null : null,
    raw_data: p.r.data,
    geocode_status: !address && !addressAlt ? "none" : p.addr || p.alt ? "pending" : "failed",
    geocode_message: !address && !addressAlt ? null : p.addr || p.alt ? null : "주소 칸이 비어 있습니다.",
  }));
  for (let i = 0; i < targets.length; i += 500) {
    const { error } = await supa.from("round_targets").insert(targets.slice(i, i + 500));
    if (error) {
      // 일부만 들어가는 일이 없도록 이번 업로드분을 모두 되돌림 (점검지 먼저, 그다음 업로드 기록)
      await supa.from("round_targets").delete().eq("batch_id", batch.id);
      await supa.from("upload_batches").delete().eq("id", batch.id);
      await supa.storage.from("uploads").remove([path]);
      return fail(`점검지 저장 실패: ${error.message}`, 500);
    }
  }

  // 5) 덮어쓰기: 새 파일 등록이 끝난 뒤 이 회차의 이전 업로드분(점검지·결과·사진·원본 파일)을 지움.
  //    새 등록이 실패하면 여기까지 오지 않으므로 이전 데이터는 그대로 남습니다.
  const replaced = await removeOldUploads(meta.roundId, batch.id);

  return NextResponse.json({ batchId: batch.id, inserted: targets.length, replaced, emptyAddress: targets.filter((t) => t.geocode_status === "failed").length });
}

// 이 회차에서 keepBatchId 가 아닌 점검지·업로드 기록과 그 사진·원본 파일을 지움
async function removeOldUploads(roundId: string, keepBatchId: string) {
  const supa = db();
  const { data: old } = await supa.from("round_targets").select("id").eq("round_id", roundId).or(`batch_id.is.null,batch_id.neq.${keepBatchId}`).limit(20000);
  const ids = (old ?? []).map((t) => t.id as string);
  const photoPaths: string[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supa.from("inspection_results").select("result_photos(storage_path)").in("round_target_id", ids.slice(i, i + 200));
    for (const r of data ?? []) for (const p of (r.result_photos ?? []) as { storage_path: string }[]) photoPaths.push(p.storage_path);
  }
  // 점검지를 지우면 결과·사진 기록도 함께 지워짐 (on delete cascade)
  for (let i = 0; i < ids.length; i += 200) await supa.from("round_targets").delete().in("id", ids.slice(i, i + 200));
  const { data: oldBatches } = await supa.from("upload_batches").select("id, file_path").eq("round_id", roundId).neq("id", keepBatchId);
  if (oldBatches?.length) await supa.from("upload_batches").delete().in("id", oldBatches.map((b) => b.id));
  const files = (oldBatches ?? []).map((b) => b.file_path as string | null).filter((p): p is string => !!p);
  for (let i = 0; i < photoPaths.length; i += 100) await supa.storage.from("photos").remove(photoPaths.slice(i, i + 100));
  if (files.length) await supa.storage.from("uploads").remove(files);
  return { targets: ids.length, photos: photoPaths.length };
}

// 업로드 창에서 '덮어쓰기' 안내에 쓰는 현재 회차의 기존 데이터 수
export async function GET(req: Request) {
  const roundId = new URL(req.url).searchParams.get("roundId");
  if (!roundId) return fail("회차가 없습니다.");
  const supa = db();
  const [t, r, p] = await Promise.all([
    supa.from("round_targets").select("id", { count: "exact", head: true }).eq("round_id", roundId),
    supa.from("inspection_results").select("id, round_targets!inner(round_id)", { count: "exact", head: true }).eq("round_targets.round_id", roundId),
    supa.from("result_photos").select("id, inspection_results!inner(round_targets!inner(round_id))", { count: "exact", head: true }).eq("inspection_results.round_targets.round_id", roundId),
  ]);
  const err = t.error ?? r.error ?? p.error;
  if (err) return fail(`불러오지 못했습니다. (${err.message})`, 500);
  return NextResponse.json({ targets: t.count ?? 0, results: r.count ?? 0, photos: p.count ?? 0 }, { headers: { "Cache-Control": "no-store" } });
}
