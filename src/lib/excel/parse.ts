// 엑셀 시트(2차원 배열)를 해석하는 순수 함수들. 브라우저와 테스트에서 같이 씁니다.

export type Cell = string | number | boolean | null | undefined;
export type ColumnMap = {
  address: string | null;     // 주소 열 (필수)
  addressAlt: string | null;  // 보조 주소 열 (주 주소가 비었거나 변환 실패 시 사용)
  name: string | null;        // 점검지 이름 열
  key: string | null;         // 관리번호 열 (회차 간 같은 점검지를 묶는 데 사용)
};

const ADDRESS_WORDS = ["도로명주소", "소재지도로명", "도로명", "주소", "소재지", "지번주소", "지번", "위치", "address"];
const NAME_WORDS = ["업소명", "상호", "사업장명", "시설명", "점검지명", "대상지명", "점검지", "대상지", "업체명", "명칭", "건물명", "이름", "성명", "name"];
const KEY_WORDS = ["관리번호", "고유번호", "인허가번호", "허가번호", "등록번호", "번호", "id"];

export const norm = (v: Cell) => (v === null || v === undefined ? "" : String(v)).replace(/\s+/g, " ").trim();
const compact = (s: string) => s.replace(/[\s_()\-·.]/g, "").toLowerCase();

// 제목줄 찾기: 위쪽 20줄 중 주소 관련 단어가 있고 비어 있지 않은 칸이 많은 줄.
// 맨 위에 '○○구 위생점검 대상 목록' 같은 제목이나 빈 줄이 있어도 찾도록 합니다.
export function detectHeaderRow(rows: Cell[][]): number {
  let best = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i++) {
    const cells = (rows[i] ?? []).map(norm).filter(Boolean);
    if (cells.length < 2) continue;
    const textCells = cells.filter((c) => isNaN(Number(c)));
    const hasAddr = cells.some((c) => ADDRESS_WORDS.some((w) => compact(c).includes(compact(w))));
    const score = textCells.length + (hasAddr ? 100 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// 제목줄 이름 정리: 빈 이름은 '열N', 같은 이름이 있으면 '_2' 를 붙여 모두 다르게.
export function makeHeaders(row: Cell[], width: number): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (let i = 0; i < width; i++) {
    let h = norm(row[i]) || `열${i + 1}`;
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    if (n > 1) h = `${h}_${n}`;
    out.push(h);
  }
  return out;
}

export type Sheet = { headers: string[]; records: Record<string, string>[]; firstRowNo: number };

// 제목줄 아래 행을 {열이름: 값} 으로. 완전히 빈 행은 건너뜁니다.
// firstRowNo: 엑셀 화면 기준 첫 데이터 행 번호 (1부터)
export function toRecords(rows: Cell[][], headerIdx: number): Sheet & { rowNos: number[] } {
  const width = Math.max(0, ...rows.slice(headerIdx).map((r) => r?.length ?? 0));
  const headers = makeHeaders(rows[headerIdx] ?? [], width);
  const records: Record<string, string>[] = [];
  const rowNos: number[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const values = headers.map((_, c) => norm(r[c]));
    if (values.every((v) => v === "")) continue;
    records.push(Object.fromEntries(headers.map((h, c) => [h, values[c]])));
    rowNos.push(i + 1);
  }
  return { headers, records, rowNos, firstRowNo: headerIdx + 2 };
}

function pick(headers: string[], words: string[], exclude: (string | null)[] = []): string | null {
  for (const w of words) {
    const hit = headers.find((h) => !exclude.includes(h) && compact(h).includes(compact(w)));
    if (hit) return hit;
  }
  return null;
}

// 값의 모양으로 주소 열 추정: '시/도/구/군/동/로/길' + 숫자가 많은 열
function looksLikeAddressColumn(headers: string[], records: Record<string, string>[]): string | null {
  const sample = records.slice(0, 30);
  let best: string | null = null;
  let bestRate = 0;
  for (const h of headers) {
    const vals = sample.map((r) => r[h]).filter(Boolean);
    if (vals.length === 0) continue;
    const hits = vals.filter((v) => /(시|도|구|군)\s/.test(v) && /(로|길|동|리|가)\s?\d/.test(v)).length;
    const rate = hits / vals.length;
    if (rate > bestRate) {
      bestRate = rate;
      best = h;
    }
  }
  return bestRate >= 0.5 ? best : null;
}

export function suggestColumns(headers: string[], records: Record<string, string>[]): ColumnMap {
  const address = pick(headers, ADDRESS_WORDS) ?? looksLikeAddressColumn(headers, records);
  // 도로명 + 지번 두 열이 다 있으면 다른 하나를 보조 주소로
  const addressAlt = address ? pick(headers, ADDRESS_WORDS, [address]) : null;
  const name = pick(headers, NAME_WORDS, [address, addressAlt]);
  const key = pick(headers, KEY_WORDS, [address, addressAlt, name]);
  return { address, addressAlt, name, key };
}
