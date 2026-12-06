import { STATUS_META, type TargetStatus } from "@/lib/targets/status";
import type { ChecklistAnswers, ChecklistTemplate } from "@/lib/checklist/hwpx";

// 다운로드용 데이터 (서버 /api/export → 브라우저)
export type ExportRow = {
  rowNo: number | null;
  name: string | null;
  raw: Record<string, unknown>;
  status: TargetStatus;
  resultText: string;
  note: string;
  inspectedAt: string | null;
  photos: string[]; // 사진 id (순서대로)
  checklist?: ChecklistAnswers;
};
export type ExportData = { roundName: string; headers: string[]; rows: ExportRow[]; template?: ChecklistTemplate | null };

// 파일 이름에 못 쓰는 글자(\ / : * ? " < > |)와 줄바꿈을 _ 로 바꿈
export function safeName(s: string) {
  const t = s.replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  return t.slice(0, 80) || "이름없음";
}

export function checklistNames(rows: ExportRow[]) {
  const used = new Set<string>();
  const key = (v: string) => v.normalize("NFC").toLowerCase();
  return rows.map((row) => {
    const base = safeName(row.name || (row.rowNo ? `대상지 ${row.rowNo}행` : "이름없음"));
    let name = base;
    const rowLabel = `(엑셀 ${row.rowNo ?? "?"}행)`;
    for (let n = 1; used.has(key(name)); n++) {
      const suffix = n === 1 ? rowLabel : `${rowLabel}_${n}`;
      name = `${base.slice(0, 80 - suffix.length)}${suffix}`;
    }
    used.add(key(name));
    return `${name}.hwpx`;
  });
}

// 사진 파일 이름: 대상지명.jpg, 여러 장이면 대상지명1.jpg, 대상지명2.jpg …
// 대상지명이 겹치면 두 번째부터 '대상지명(엑셀 N행)' 으로 구분
export function photoNames(rows: ExportRow[]): string[][] {
  const used = new Set<string>();
  return rows.map((r) => {
    if (!r.photos.length) return [];
    let base = safeName(r.name || (r.rowNo ? `${r.rowNo}행` : "이름없음"));
    if (used.has(base)) base = safeName(`${base}(엑셀 ${r.rowNo ?? "?"}행)`);
    let k = 2;
    while (used.has(base)) base = safeName(`${base}_${k++}`);
    used.add(base);
    return r.photos.length === 1 ? [`${base}.jpg`] : r.photos.map((_, i) => `${base}${i + 1}.jpg`);
  });
}

const fmtDate = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 업로드한 원본 엑셀 열 뒤에 붙는 점검 결과 열 (사용자 요청: 점검상태·점검결과·특이사항·점검일시, 그 뒤 사진 수)
export const RESULT_COLUMNS = ["점검상태", "점검결과", "특이사항", "점검일시", "사진 수"];
// 원본 양식에 이미 있는 같은 뜻의 열 이름 (그 칸에 채우고 새 열은 붙이지 않음)
const ALIASES: Record<string, string[]> = { 점검일시: ["점검일자"] };

// 시트 내용: 원본 엑셀 열(원래 순서) + 점검 결과 열.
// 원본에 같은 이름의 열(예: 업로드 양식의 빈 '점검상태'·'점검결과' 칸)이 있으면 새 열을 덧붙이지 않고 그 칸에 결과를 채웁니다.
export function sheetRows(data: ExportData): unknown[][] {
  const target = (c: string) => [c, ...(ALIASES[c] ?? [])].find((n) => data.headers.includes(n)) ?? c;
  const head = [...data.headers, ...RESULT_COLUMNS.filter((c) => !data.headers.includes(target(c)))];
  const body = data.rows.map((r) => {
    const values: Record<string, unknown> = {
      점검상태: STATUS_META[r.status].label,
      점검결과: r.resultText,
      특이사항: r.note,
      점검일시: fmtDate(r.inspectedAt),
      "사진 수": r.photos.length,
    };
    const res: Record<string, unknown> = {};
    for (const c of RESULT_COLUMNS) res[target(c)] = values[c];
    return head.map((h) => (h in res ? res[h] : (r.raw[h] ?? "")) as unknown);
  });
  return [head, ...body];
}
