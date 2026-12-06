// 회차·점검지·결과·사진·점검표를 이 브라우저의 IndexedDB에 둡니다.
import type { ColumnMap } from "@/lib/excel/parse";
import { cleanAddress } from "@/lib/geocode/clean";
import type { ExportData, ExportRow } from "@/lib/export/build";
import { compatibleAnswers, parseChecklist, stampAnswers, type ChecklistTemplate } from "@/lib/checklist/hwpx";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_TEXT } from "@/lib/results/rules";
import type { TargetStatus } from "@/lib/targets/status";
import { allByIndex, allOf, getOne, putOne, resetLocalDb, txDelete, txGetAll, txPut, withTx } from "./db";

export { resetLocalDb };

const ROUND_KEY = "inspection-round-id";
const MAX_ROWS = 5000;
const MAX_FILE = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const STATUSES: TargetStatus[] = ["done", "incomplete", "on_hold"];

export type GeoJson =
  | { status: "success"; clean: string; lat: number; lng: number; label: string; message?: string }
  | { status: "multiple"; clean: string; candidates: { label: string; lat: number; lng: number }[]; message: string }
  | { status: "failed"; clean: string; message: string };

export type GeoCounts = Record<"pending" | "success" | "multiple" | "failed" | "manual" | "none", number>;

type RoundRec = {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: "active" | "closed";
  locked: boolean;
  created_at: string;
};

type BatchRec = {
  id: string;
  round_id: string;
  file_name: string;
  file: Blob;
  sheet_name: string;
  header_row: number;
  headers: string[];
  column_map: ColumnMap;
  row_count: number;
  created_at: string;
};

export type TargetRec = {
  id: string;
  round_id: string;
  batch_id: string;
  row_no: number | null;
  name: string | null;
  address_raw: string | null;
  address_alt: string | null;
  address_clean: string | null;
  lat: number | null;
  lng: number | null;
  geocode_status: keyof GeoCounts;
  geocode_candidates: { label: string; lat: number; lng: number }[] | null;
  geocode_message: string | null;
  raw_data: Record<string, string>;
  status: TargetStatus;
  created_at: string;
  updated_at: string;
};

type ResultRec = {
  id: string;
  round_id: string;
  round_target_id: string;
  status: TargetStatus;
  result_text: string | null;
  note: string | null;
  inspected_at: string;
  checklist?: unknown;
  updated_at: string;
};

type PhotoRec = {
  id: string;
  round_id: string;
  result_id: string;
  blob: Blob;
  width: number | null;
  height: number | null;
  sort_order: number;
  created_at: string;
};

type ChecklistRec = {
  round_id: string;
  file_name: string;
  version: string;
  spec: ChecklistTemplate["spec"];
  file: Blob;
};

type CacheRec = { address_clean: string; lat: number; lng: number; label: string };

export type Shell = {
  rounds: { id: string; name: string; count: number; locked: boolean }[];
  current: { id: string; name: string; locked: boolean; targetCount: number } | null;
  pending: number;
};

const listeners = new Set<() => void>();
let memoryRound: string | null = null;

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  listeners.forEach((fn) => fn());
}

function readRoundId() {
  try {
    if (typeof localStorage === "undefined") return memoryRound;
    return localStorage.getItem(ROUND_KEY);
  } catch {
    return memoryRound;
  }
}

function writeRoundId(id: string | null) {
  memoryRound = id;
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(ROUND_KEY, id);
    else localStorage.removeItem(ROUND_KEY);
  } catch { /* 저장소를 못 쓰는 환경에서는 메모리 값만 유지 */ }
}

export async function resetBrowserDb() {
  memoryRound = null;
  writeRoundId(null);
  await resetLocalDb();
}

const byRow = (a: { row_no: number | null; id: string }, b: { row_no: number | null; id: string }) =>
  (a.row_no ?? 0) - (b.row_no ?? 0) || a.id.localeCompare(b.id);

function templateOf(row: ChecklistRec | undefined): ChecklistTemplate | null {
  if (!row) return null;
  return { fileName: row.file_name, version: row.version, spec: row.spec };
}

function blankCounts(): GeoCounts {
  return { pending: 0, success: 0, multiple: 0, failed: 0, manual: 0, none: 0 };
}

export async function getRound(id: string) {
  return getOne<RoundRec>("rounds", id);
}

export async function getTarget(id: string) {
  return getOne<TargetRec>("targets", id);
}

export async function listTargets(roundId: string) {
  return allByIndex<TargetRec>("targets", "round_id", roundId);
}

export async function readCachedGeocode(address: string): Promise<GeoJson | null> {
  const clean = cleanAddress(address);
  if (!clean) return null;
  const row = await getOne<CacheRec>("geocache", clean);
  if (!row || row.lat == null || row.lng == null) return null;
  return { status: "success", clean, lat: row.lat, lng: row.lng, label: row.label };
}

export async function applyGeocode(id: string, result: GeoJson, opts?: { silent?: boolean }) {
  const cur = await getOne<TargetRec>("targets", id);
  if (!cur) throw new Error("점검지를 찾을 수 없습니다.");
  const now = new Date().toISOString();
  const patch: TargetRec = result.status === "success"
    ? { ...cur, geocode_status: "success", lat: result.lat, lng: result.lng, address_clean: result.clean, geocode_candidates: null, geocode_message: result.message ?? null, updated_at: now }
    : result.status === "multiple"
      ? { ...cur, geocode_status: "multiple", lat: null, lng: null, address_clean: result.clean, geocode_candidates: result.candidates, geocode_message: result.message, updated_at: now }
      : { ...cur, geocode_status: "failed", lat: null, lng: null, address_clean: result.clean, geocode_candidates: null, geocode_message: result.message, updated_at: now };
  await putOne("targets", patch);
  if (result.status === "success" && result.clean) {
    await putOne("geocache", { address_clean: result.clean, lat: result.lat, lng: result.lng, label: result.label } satisfies CacheRec);
  }
  if (!opts?.silent) notify();
  return patch.geocode_status;
}

export async function geoCounts(roundId: string): Promise<GeoCounts> {
  const counts = blankCounts();
  for (const row of await listTargets(roundId)) counts[row.geocode_status] += 1;
  return counts;
}

export async function loadShell(): Promise<Shell> {
  const rounds = (await allOf<RoundRec>("rounds")).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const listed = await Promise.all(rounds.map(async (round) => ({
    id: round.id,
    name: round.name,
    locked: round.locked,
    count: (await listTargets(round.id)).length,
  })));
  const picked = listed.find((round) => round.id === readRoundId()) ?? listed[0] ?? null;
  const current = picked ? { id: picked.id, name: picked.name, locked: picked.locked, targetCount: picked.count } : null;
  const pending = current ? (await geoCounts(current.id)).pending : 0;
  return { rounds: listed, current, pending };
}

export async function createRound(name: string): Promise<{ error: string } | { ok: true; at: number }> {
  const trimmed = name.trim();
  if (!trimmed) return { error: "회차 이름을 입력하세요." };
  if (trimmed.length > 100) return { error: "회차 이름은 100자 이내로 입력하세요." };
  const round: RoundRec = {
    id: crypto.randomUUID(),
    name: trimmed,
    start_date: null,
    end_date: null,
    status: "active",
    locked: false,
    created_at: new Date().toISOString(),
  };
  await putOne("rounds", round);
  writeRoundId(round.id);
  notify();
  return { ok: true, at: Date.now() };
}

export async function selectRound(roundId: string) {
  const round = await getRound(roundId);
  if (!round) return;
  writeRoundId(round.id);
  notify();
}

export async function deleteRound(roundId: string): Promise<{ error: string } | { ok: true; warning?: string }> {
  if (!UUID.test(roundId)) return { error: "삭제할 회차를 다시 선택해 주세요." };
  const round = await getRound(roundId);
  if (!round) return { error: "이미 삭제되었거나 없는 회차예요." };
  if (round.locked) return { error: "잠긴 회차는 삭제할 수 없어요." };
  await withTx(["rounds", "batches", "targets", "results", "photos", "checklists"], "readwrite", async (tx) => {
    const [targets, results, photos, batches] = await Promise.all([
      txGetAll<TargetRec>(tx, "targets", "round_id", round.id),
      txGetAll<ResultRec>(tx, "results", "round_id", round.id),
      txGetAll<PhotoRec>(tx, "photos", "round_id", round.id),
      txGetAll<BatchRec>(tx, "batches", "round_id", round.id),
    ]);
    for (const photo of photos) await txDelete(tx, "photos", photo.id);
    for (const result of results) await txDelete(tx, "results", result.id);
    for (const target of targets) await txDelete(tx, "targets", target.id);
    for (const batch of batches) await txDelete(tx, "batches", batch.id);
    await txDelete(tx, "checklists", round.id);
    await txDelete(tx, "rounds", round.id);
  });
  if (readRoundId() === round.id) writeRoundId(null);
  notify();
  return { ok: true };
}

export async function uploadFootprint(roundId: string) {
  const [targets, results, photos] = await Promise.all([
    listTargets(roundId),
    allByIndex<ResultRec>("results", "round_id", roundId),
    allByIndex<PhotoRec>("photos", "round_id", roundId),
  ]);
  return { targets: targets.length, results: results.length, photos: photos.length };
}

export async function saveUpload(input: {
  roundId: string;
  file: Blob;
  fileName: string;
  sheetName: string;
  headerRow: number;
  headers: string[];
  columnMap: ColumnMap;
  rows: { rowNo: number; data: Record<string, string> }[];
}): Promise<{ error: string } | { inserted: number; emptyAddress: number }> {
  if (input.file.size > MAX_FILE) return { error: "파일이 20MB를 넘습니다." };
  if (!input.columnMap) return { error: "업로드 정보가 올바르지 않습니다." };
  if (input.columnMap.address && !input.headers?.includes(input.columnMap.address)) return { error: "주소 열을 다시 골라 주세요." };
  if (!Array.isArray(input.rows) || input.rows.length === 0) return { error: "등록할 행이 없습니다." };
  if (input.rows.length > MAX_ROWS) return { error: `한 번에 ${MAX_ROWS.toLocaleString()}행까지 올릴 수 있습니다.` };
  const round = await getRound(input.roundId);
  if (!round) return { error: "회차를 찾을 수 없습니다." };
  if (round.locked) return { error: "잠긴 회차에는 등록할 수 없습니다." };

  const { address, addressAlt, name } = input.columnMap;
  const now = new Date().toISOString();
  const batch: BatchRec = {
    id: crypto.randomUUID(),
    round_id: round.id,
    file_name: input.fileName,
    file: input.file,
    sheet_name: input.sheetName,
    header_row: input.headerRow,
    headers: input.headers,
    column_map: input.columnMap,
    row_count: input.rows.length,
    created_at: now,
  };
  const targets: TargetRec[] = input.rows.map((row) => {
    const addr = address ? (row.data[address] ?? "").trim() : "";
    const alt = addressAlt ? (row.data[addressAlt] ?? "").trim() : "";
    const fallback = Object.values(row.data).map((value) => String(value ?? "").trim()).filter(Boolean).slice(0, 3).join(" · ") || null;
    const hasAddress = Boolean(addr || alt);
    return {
      id: crypto.randomUUID(),
      round_id: round.id,
      batch_id: batch.id,
      row_no: row.rowNo,
      name: name ? row.data[name]?.trim() || fallback : fallback,
      address_raw: addr || alt || null,
      address_alt: addr ? alt || null : null,
      address_clean: null,
      lat: null,
      lng: null,
      geocode_status: !address && !addressAlt ? "none" : hasAddress ? "pending" : "failed",
      geocode_candidates: null,
      geocode_message: !address && !addressAlt ? null : hasAddress ? null : "주소 칸이 비어 있습니다.",
      raw_data: row.data,
      status: "incomplete",
      created_at: now,
      updated_at: now,
    };
  });

  await withTx(["batches", "targets", "results", "photos"], "readwrite", async (tx) => {
    await txPut(tx, "batches", batch);
    for (let i = 0; i < targets.length; i += 200) await Promise.all(targets.slice(i, i + 200).map((target) => txPut(tx, "targets", target)));
    const [existingTargets, results, photos, batches] = await Promise.all([
      txGetAll<TargetRec>(tx, "targets", "round_id", round.id),
      txGetAll<ResultRec>(tx, "results", "round_id", round.id),
      txGetAll<PhotoRec>(tx, "photos", "round_id", round.id),
      txGetAll<BatchRec>(tx, "batches", "round_id", round.id),
    ]);
    const oldIds = new Set(existingTargets.filter((target) => target.batch_id !== batch.id).map((target) => target.id));
    const oldResultIds = new Set(results.filter((result) => oldIds.has(result.round_target_id)).map((result) => result.id));
    for (const photo of photos) if (oldResultIds.has(photo.result_id)) await txDelete(tx, "photos", photo.id);
    for (const result of results) if (oldResultIds.has(result.id)) await txDelete(tx, "results", result.id);
    for (const id of oldIds) await txDelete(tx, "targets", id);
    for (const old of batches) if (old.id !== batch.id) await txDelete(tx, "batches", old.id);
  });
  notify();
  return { inserted: targets.length, emptyAddress: targets.filter((target) => target.geocode_status === "failed").length };
}

export async function dashboard(roundId: string) {
  const targets = await listTargets(roundId);
  const counts: Record<TargetStatus, number> = { done: 0, incomplete: 0, on_hold: 0 };
  let pending = 0;
  let failed = 0;
  let multiple = 0;
  for (const target of targets) {
    counts[target.status] += 1;
    if (target.geocode_status === "pending") pending += 1;
    if (target.geocode_status === "failed") failed += 1;
    if (target.geocode_status === "multiple") multiple += 1;
  }
  const template = templateOf(await getOne<ChecklistRec>("checklists", roundId));
  return { roundId, counts, pending, failed, multiple, template };
}

export async function mapRows(roundId: string) {
  const [targets, batches] = await Promise.all([
    listTargets(roundId),
    allByIndex<BatchRec>("batches", "round_id", roundId),
  ]);
  const order = new Map(batches.map((batch) => [batch.id, batch.headers]));
  return targets.slice().sort(byRow).map((row) => {
    const raw = row.raw_data ?? {};
    const keys = order.get(row.batch_id) ?? Object.keys(raw);
    return {
      id: row.id,
      rowNo: row.row_no,
      name: row.name,
      address: row.address_raw,
      lat: row.lat,
      lng: row.lng,
      status: row.status,
      geocode: row.geocode_status,
      info: keys.filter((key) => raw[key] !== undefined && raw[key] !== "").map((key) => [key, String(raw[key])] as [string, string]),
    };
  });
}

export async function inspectionBundle(roundId: string) {
  const round = await getRound(roundId);
  if (!round) return null;
  const [targets, results, photos, checklist] = await Promise.all([
    listTargets(roundId),
    allByIndex<ResultRec>("results", "round_id", roundId),
    allByIndex<PhotoRec>("photos", "round_id", roundId),
    getOne<ChecklistRec>("checklists", roundId),
  ]);
  const template = templateOf(checklist);
  const resultByTarget = new Map(results.map((result) => [result.round_target_id, result]));
  const photosByResult = new Map<string, PhotoRec[]>();
  for (const photo of photos) {
    const list = photosByResult.get(photo.result_id) ?? [];
    list.push(photo);
    photosByResult.set(photo.result_id, list);
  }
  return {
    locked: round.locked,
    template,
    targets: targets.slice().sort(byRow).map((target) => {
      const result = resultByTarget.get(target.id);
      return {
        id: target.id,
        rowNo: target.row_no,
        name: target.name,
        address: target.address_raw,
        status: target.status,
        result: result ? {
          resultText: result.result_text ?? "",
          note: result.note ?? "",
          inspectedAt: result.inspected_at,
          ...(template ? { checklist: compatibleAnswers(template.spec, result.checklist) } : {}),
          photos: (photosByResult.get(result.id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((photo) => photo.id),
        } : null,
      };
    }),
  };
}

export async function listIssues(roundId: string) {
  const targets = await listTargets(roundId);
  const issues = targets
    .filter((target) => target.geocode_status === "failed" || target.geocode_status === "multiple")
    .sort(byRow)
    .slice(0, 1000)
    .map((target) => ({
      id: target.id,
      row_no: target.row_no,
      name: target.name,
      address_raw: target.address_raw,
      address_alt: target.address_alt,
      geocode_status: target.geocode_status as "failed" | "multiple",
      geocode_message: target.geocode_message,
      geocode_candidates: target.geocode_candidates,
    }));
  const points = targets.filter((target) => target.lat != null && target.lng != null);
  const center = points.length
    ? { lat: points.reduce((sum, target) => sum + (target.lat ?? 0), 0) / points.length, lng: points.reduce((sum, target) => sum + (target.lng ?? 0), 0) / points.length }
    : null;
  return { issues, center };
}

async function lockedMessage(roundId: string) {
  const round = await getRound(roundId);
  if (!round) return "회차를 찾을 수 없습니다.";
  if (round.locked) return "잠긴 회차라 수정할 수 없습니다.";
  return null;
}

export async function setTargetAddress(id: string, address: string) {
  const target = await getOne<TargetRec>("targets", id);
  if (!target) return { error: "점검지를 찾을 수 없습니다." };
  const locked = await lockedMessage(target.round_id);
  if (locked) return { error: locked };
  await putOne("targets", { ...target, address_raw: address, updated_at: new Date().toISOString() });
  return { ok: true as const };
}

export async function pickCandidate(id: string, index: number) {
  const target = await getOne<TargetRec>("targets", id);
  const choice = target?.geocode_candidates?.[index];
  if (!target || !choice) return { error: "후보를 찾을 수 없습니다." };
  const locked = await lockedMessage(target.round_id);
  if (locked) return { error: locked };
  await putOne("targets", {
    ...target,
    lat: choice.lat,
    lng: choice.lng,
    geocode_status: "manual",
    geocode_message: `후보 선택: ${choice.label}`,
    updated_at: new Date().toISOString(),
  });
  notify();
  return { ok: true as const };
}

export async function setLocation(id: string, pos: { lat: number; lng: number }) {
  if (typeof pos.lat !== "number" || typeof pos.lng !== "number" || !(pos.lat > 32 && pos.lat < 39.5) || !(pos.lng > 123 && pos.lng < 132.5)) {
    return { error: "지도 위의 위치를 다시 찍어 주세요." };
  }
  const target = await getOne<TargetRec>("targets", id);
  if (!target) return { error: "점검지를 찾을 수 없습니다." };
  const locked = await lockedMessage(target.round_id);
  if (locked) return { error: locked };
  await putOne("targets", {
    ...target,
    lat: pos.lat,
    lng: pos.lng,
    geocode_status: "manual",
    geocode_message: "지도에서 직접 지정",
    updated_at: new Date().toISOString(),
  });
  notify();
  return { ok: true as const };
}

export async function saveResult(input: {
  targetId: string;
  status: string;
  resultText: string;
  checklist?: unknown;
  checklistVersion?: string | null;
  keep: string[];
  photos: { blob: Blob; type: string; w: number; h: number }[];
}): Promise<{ error: string } | { ok: true; inspectedAt: string }> {
  if (!STATUSES.includes(input.status as TargetStatus)) return { error: "점검 상태를 고르세요." };
  const status = input.status as TargetStatus;
  const target = await getOne<TargetRec>("targets", input.targetId);
  if (!target) return { error: "점검지를 찾을 수 없습니다." };
  const locked = await lockedMessage(target.round_id);
  if (locked) return { error: locked };
  for (const photo of input.photos) {
    if (!/^image\/(jpeg|png|webp)$/.test(photo.type)) return { error: "사진은 JPG, PNG, WEBP 만 올릴 수 있습니다." };
    if (photo.blob.size > MAX_PHOTO_BYTES) return { error: "사진 한 장이 너무 큽니다." };
  }
  let checklist: unknown;
  if (input.checklist !== undefined) {
    const saved = await getOne<ChecklistRec>("checklists", target.round_id);
    if (!saved || saved.version !== input.checklistVersion) return { error: "점검표 양식이 바뀌었어요. 다시 열어 확인해 주세요." };
    try { checklist = stampAnswers(saved.spec, input.checklist); }
    catch { return { error: "점검표 내용을 읽지 못했어요." }; }
  }
  const results = await allByIndex<ResultRec>("results", "round_target_id", target.id);
  const prev = results[0];
  const oldPhotos = prev ? await allByIndex<PhotoRec>("photos", "result_id", prev.id) : [];
  const kept = oldPhotos.filter((photo) => input.keep.includes(photo.id));
  if (kept.length + input.photos.length > MAX_PHOTOS) return { error: `사진은 점검지당 ${MAX_PHOTOS}장까지입니다.` };
  const now = new Date().toISOString();
  const result: ResultRec = {
    id: prev?.id ?? crypto.randomUUID(),
    round_id: target.round_id,
    round_target_id: target.id,
    status,
    result_text: input.resultText.trim().slice(0, MAX_TEXT) || null,
    note: prev?.note ?? null,
    inspected_at: now,
    updated_at: now,
    ...(checklist !== undefined ? { checklist } : prev?.checklist !== undefined ? { checklist: prev.checklist } : {}),
  };
  const removed = oldPhotos.filter((photo) => !input.keep.includes(photo.id));
  const added: PhotoRec[] = input.photos.map((photo, index) => ({
    id: crypto.randomUUID(),
    round_id: target.round_id,
    result_id: result.id,
    blob: photo.blob,
    width: photo.w || null,
    height: photo.h || null,
    sort_order: kept.length + index,
    created_at: now,
  }));
  await withTx(["results", "photos", "targets"], "readwrite", async (tx) => {
    await txPut(tx, "results", result);
    for (const photo of removed) await txDelete(tx, "photos", photo.id);
    for (const photo of added) await txPut(tx, "photos", photo);
    await txPut(tx, "targets", { ...target, status, updated_at: now });
  });
  notify();
  return { ok: true, inspectedAt: now };
}

export async function photoBlob(id: string) {
  return (await getOne<PhotoRec>("photos", id))?.blob ?? null;
}

export async function saveChecklist(roundId: string, file: File, expectedVersion: string | null): Promise<{ error: string } | ChecklistTemplate> {
  if (/\.hwp$/i.test(file.name)) return { error: "한글에서 HWPX로 저장해 올려 주세요." };
  if (!/\.hwpx$/i.test(file.name)) return { error: "HWPX 파일만 올릴 수 있어요." };
  if (file.size > 10 * 1024 * 1024) return { error: "점검표 양식은 10MB까지 올릴 수 있어요." };
  const round = await getRound(roundId);
  if (!round) return { error: "점검 회차가 없어요." };
  if (round.locked) return { error: "잠긴 회차의 양식은 바꿀 수 없어요." };
  const previous = await getOne<ChecklistRec>("checklists", roundId);
  if ((expectedVersion || null) !== (previous?.version ?? null)) return { error: "다른 곳에서 양식이 바뀌었어요. 화면을 다시 열어 주세요." };
  let spec: ChecklistTemplate["spec"];
  try { spec = parseChecklist(new Uint8Array(await file.arrayBuffer())); }
  catch (error) { return { error: error instanceof Error ? error.message : "점검표 양식을 읽지 못했어요." }; }
  const next: ChecklistRec = {
    round_id: roundId,
    file_name: file.name.slice(0, 200),
    version: `${crypto.randomUUID()}.hwpx`,
    spec,
    file,
  };
  await putOne("checklists", next);
  notify();
  return { fileName: next.file_name, version: next.version, spec: next.spec };
}

export async function deleteChecklist(roundId: string, version: string | null) {
  const round = await getRound(roundId);
  if (!round) return { error: "점검 회차가 없어요." };
  if (round.locked) return { error: "잠긴 회차의 양식은 삭제할 수 없어요." };
  const previous = await getOne<ChecklistRec>("checklists", roundId);
  if (!previous) return { error: "삭제할 점검표 양식이 없어요." };
  if ((version || null) !== previous.version) return { error: "다른 곳에서 양식이 바뀌었어요. 화면을 다시 열어 주세요." };
  await withTx(["checklists"], "readwrite", async (tx) => { await txDelete(tx, "checklists", roundId); });
  notify();
  return { ok: true as const };
}

export async function checklistBytes(roundId: string) {
  const row = await getOne<ChecklistRec>("checklists", roundId);
  if (!row) return null;
  return new Uint8Array(await row.file.arrayBuffer());
}

export async function exportData(roundId: string): Promise<{ error: string } | ExportData> {
  const round = await getRound(roundId);
  if (!round) return { error: "점검 회차가 없습니다." };
  const [targets, batches, results, photos, checklist] = await Promise.all([
    listTargets(roundId),
    allByIndex<BatchRec>("batches", "round_id", roundId),
    allByIndex<ResultRec>("results", "round_id", roundId),
    allByIndex<PhotoRec>("photos", "round_id", roundId),
    getOne<ChecklistRec>("checklists", roundId),
  ]);
  const template = templateOf(checklist);
  const ordered = batches.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  const headers: string[] = [];
  for (const batch of ordered) for (const header of batch.headers) if (!headers.includes(header)) headers.push(header);
  const batchOrder = new Map(ordered.map((batch, index) => [batch.id, index]));
  const resultByTarget = new Map(results.map((result) => [result.round_target_id, result]));
  const photosByResult = new Map<string, PhotoRec[]>();
  for (const photo of photos) {
    const list = photosByResult.get(photo.result_id) ?? [];
    list.push(photo);
    photosByResult.set(photo.result_id, list);
  }
  const rows: ExportRow[] = targets
    .slice()
    .sort((a, b) => (batchOrder.get(a.batch_id) ?? 0) - (batchOrder.get(b.batch_id) ?? 0) || (a.row_no ?? 0) - (b.row_no ?? 0))
    .map((target) => {
      const result = resultByTarget.get(target.id);
      return {
        rowNo: target.row_no,
        name: target.name,
        raw: target.raw_data ?? {},
        status: target.status,
        resultText: result?.result_text ?? "",
        note: result?.note ?? "",
        inspectedAt: result?.inspected_at ?? null,
        photos: (result ? photosByResult.get(result.id) ?? [] : []).slice().sort((a, b) => a.sort_order - b.sort_order).map((photo) => photo.id),
        ...(template ? { checklist: compatibleAnswers(template.spec, result?.checklist) } : {}),
      };
    });
  return { roundName: round.name, headers, rows, template };
}
