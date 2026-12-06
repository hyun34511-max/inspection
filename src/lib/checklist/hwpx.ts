// 한글(hwpx) 점검표 양식 읽기·채우기.
// hwpx 는 zip 안에 XML(Contents/section*.xml)이 든 파일입니다. 표 구조만 읽고, 다운로드 때는 원본 XML 에
// 체크 표시와 글자를 채우고 체크 표시만 가운데 정렬합니다. (브라우저와 서버 양쪽에서 씁니다)
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

export type ChecklistCol = { label: string; col: number };
export type ChecklistItem = { id: string; row: number; field: string; label: string };
export type ChecklistSpec = {
  section: string; // 표가 있는 XML 파일 (예: Contents/section0.xml)
  table: number; // 그 파일 안에서 몇 번째 표인지 (0부터, 표 안의 표 포함 순서)
  options: ChecklistCol[]; // 라디오로 고르는 칸 (적정·부적정·해당없음 …)
  texts: ChecklistCol[]; // 글로 적는 칸 (시정사항·비고 …)
  items: ChecklistItem[];
  taggedAnswers?: true; // 기존 참조 구현의 미표시 답은 기존 양식에서만 읽음
};
// 점검지 하나의 답: 항목 id → 고른 칸 이름(o) + 글 칸(t)
export type ChecklistAnswer = { o?: string; t?: Record<string, string> };
export type ChecklistAnswers = Record<string, ChecklistAnswer>;
export type ChecklistTemplate = { fileName: string; version: string; spec: ChecklistSpec };

export const CHECK_MARK = "√";

// ───────── XML 조각 찾기 (같은 이름 태그가 안에 또 있어도 짝을 맞춤) ─────────
type Span = { start: number; end: number }; // xml.slice(start, end) = <tag ...>...</tag>
function elements(xml: string, tag: string, from = 0, to = xml.length, topOnly = true): Span[] {
  const open = new RegExp(`<${tag}[\\s>/]|</${tag}>`, "g");
  const out: Span[] = [];
  const stack: number[] = [];
  open.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = open.exec(xml)) && m.index < to) {
    if (m[0].startsWith("</")) {
      const s = stack.pop();
      if (s !== undefined && (!topOnly || stack.length === 0)) out.push({ start: s, end: m.index + m[0].length });
    } else {
      const close = xml.indexOf(">", m.index);
      if (xml[close - 1] === "/") {
        if (!topOnly || stack.length === 0) out.push({ start: m.index, end: close + 1 });
      } else stack.push(m.index);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x[\da-f]+|\d+);/gi, (entity, n: string) => {
    const code = n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : entity;
  }).replace(/&amp;/g, "&");
const encode = (s: string) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// 표 안에서 셀 내용의 글자 (안쪽 표 글자는 빼지 않음 — 머리글 판단용으로 충분)
function textOf(xml: string) {
  return [...xml.matchAll(/<hp:t(?:\s[^>]*)?>([\s\S]*?)<\/hp:t>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, ""))).join("");
}
const norm = (s: string) => s.replace(/\s+/g, "");
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

type Cell = Span & { col: number; row: number; colSpan: number; rowSpan: number; text: string; paras: string[] };
function cellsOf(xml: string, tbl: Span): Cell[] {
  // 표 바로 아래 셀만 (hp:tbl > hp:tr > hp:tc). 안쪽 표의 셀은 그 표에서 따로 읽음
  const inner = elements(xml, "hp:tbl", tbl.start + 1, tbl.end - 1);
  const isInner = (p: number) => inner.some((t) => p > t.start && p < t.end);
  return elements(xml, "hp:tc", tbl.start, tbl.end)
    .filter((c) => !isInner(c.start))
    .map((c) => {
      const s = xml.slice(c.start, c.end);
      // 셀 주소·크기는 셀 끝쪽에 있음 (안쪽 표의 주소와 헷갈리지 않게 마지막 것을 씀)
      const addr = [...s.matchAll(/<hp:cellAddr colAddr="(\d+)" rowAddr="(\d+)"/g)].pop();
      const span = [...s.matchAll(/<hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"/g)].pop();
      return { ...c, col: +(addr?.[1] ?? 0), row: +(addr?.[2] ?? 0), colSpan: +(span?.[1] ?? 1), rowSpan: +(span?.[2] ?? 1), text: clean(textOf(s)), paras: elements(s, "hp:p").map((p) => textOf(s.slice(p.start, p.end))) };
    });
}

const TEXT_COL = /(사항|내용|의견|사유|비고|조치|메모)$/;
const OPTION_PAIRS = [["적정", "부적정"], ["예", "아니오"], ["양호", "불량"], ["이행", "미이행"], ["있음", "없음"], ["O", "X"]];

// 표 하나에서 점검표 구조 찾기. 못 찾으면 null
function specOfTable(cells: Cell[]): Omit<ChecklistSpec, "section" | "table"> | null {
  if (!cells.length) return null;
  // 1) '점검 결과'처럼 여러 칸을 묶은 머리글 → 바로 아래 줄의 칸들이 선택지
  let group: Cell[] = [];
  let parent: Cell | null = null;
  for (const c of cells) {
    if (c.colSpan < 2 || !/결과|판정|평가|여부/.test(norm(c.text))) continue;
    const below = cells.filter((d) => d.row === c.row + c.rowSpan && d.col >= c.col && d.col < c.col + c.colSpan);
    if (below.filter((d) => !TEXT_COL.test(norm(d.text)) && d.text).length >= 2) {
      group = below;
      parent = c;
      break;
    }
  }
  // 2) 없으면 '적정'·'부적정' 같은 짝이 한 줄에 있는 곳
  if (!group.length) {
    for (const [a, b] of OPTION_PAIRS) {
      const ca = cells.find((c) => norm(c.text) === a);
      const cb = ca && cells.find((c) => norm(c.text) === b && c.row === ca.row);
      if (ca && cb) {
        group = cells.filter((c) => c.row === ca.row && c.col >= Math.min(ca.col, cb.col)).sort((x, y) => x.col - y.col);
        break;
      }
    }
  }
  if (!group.length) return null;
  const headRow = Math.min(...group.map((c) => c.row), parent?.row ?? Infinity);
  const headEnd = Math.max(...group.map((c) => c.row + c.rowSpan));
  const heads = cells.filter((c) => c.row >= headRow && c.row < headEnd);
  const firstOpt = Math.min(...group.map((c) => c.col));

  const options: ChecklistCol[] = [];
  const texts: ChecklistCol[] = [];
  for (const c of group.sort((x, y) => x.col - y.col)) {
    if (!c.text) continue;
    (TEXT_COL.test(norm(c.text)) ? texts : options).push({ label: norm(c.text), col: c.col });
  }
  // 묶음 밖 오른쪽 머리글(비고 등)은 글 칸
  for (const c of heads.sort((x, y) => x.col - y.col)) {
    if (c === parent || group.includes(c) || c.col <= firstOpt || !c.text) continue;
    if (c.col >= (parent ? parent.col + parent.colSpan : firstOpt) && TEXT_COL.test(norm(c.text)) && !texts.some((t) => t.col === c.col)) texts.push({ label: norm(c.text), col: c.col });
  }
  if (options.length < 2) return null;

  // 항목 칸·분야 칸
  const left = heads.filter((c) => c.col < firstOpt);
  const itemHead = left.find((c) => /항목|내용|점검사항|확인사항/.test(norm(c.text))) ?? left.sort((a, b) => b.col - a.col)[0];
  const itemCol = itemHead ? itemHead.col : firstOpt - 1;
  const fieldHead = left.find((c) => c !== itemHead && /분야|구분|영역|부문/.test(norm(c.text))) ?? left.filter((c) => c.col < itemCol).sort((a, b) => a.col - b.col)[0];
  const fieldCol = fieldHead ? fieldHead.col : -1;

  const items: ChecklistItem[] = [];
  const rows = [...new Set(cells.filter((c) => c.row >= headEnd).map((c) => c.row))].sort((a, b) => a - b);
  for (const r of rows) {
    // 이 줄에 선택지 칸이 모두 따로 있어야 항목으로 봄
    if (!options.every((o) => cells.some((c) => c.row === r && c.col === o.col && c.colSpan === 1))) continue;
    const item = cells.find((c) => c.row === r && c.col === itemCol);
    const field = fieldCol >= 0 ? cells.find((c) => c.col === fieldCol && c.row <= r && r < c.row + c.rowSpan) : undefined;
    if (!item?.text && !field?.text) continue;
    // 분야 칸은 세로로 늘어놓느라 글자 사이를 띄운 경우가 많아('사  업') 두 칸 이상 띄움은 붙임
    const fieldText = field ? clean(field.paras.map((p) => p.replace(/\s{2,}/g, "").replace(/(?<![가-힣])([가-힣]) (?=[가-힣])/g, "$1")).join("")) : "";
    items.push({ id: `r${r}`, row: r, field: fieldText, label: item?.text || fieldText });
  }
  if (!items.length) return null;
  return { options, texts, items };
}

const sectionNames = (files: Record<string, Uint8Array>) =>
  Object.keys(files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => +a.replace(/\D/g, "") - +b.replace(/\D/g, ""));

export const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;

function openHwpx(file: Uint8Array) {
  let count = 0, expanded = 0;
  if (file.byteLength > MAX_TEMPLATE_BYTES) throw new Error("점검표 양식은 10MB까지 올릴 수 있어요.");
  const files = unzipSync(file, { filter: ({ name, originalSize }) => {
    expanded += originalSize;
    if (++count > 1024 || expanded > 32 * 1024 * 1024 || (/^Contents\/section\d+\.xml$/.test(name) && originalSize > 2 * 1024 * 1024)) {
      throw new Error("점검표 문서의 압축을 풀었을 때 내용이 너무 커요.");
    }
    if (/^(?:[\\/]|[A-Za-z]:)|\\|[\x00-\x1F]|(?:^|\/)\.\.(?:\/|$)/.test(name) || ["__proto__", "constructor", "prototype", "then"].includes(name)) throw new Error("올바르지 않은 점검표 파일이에요.");
    return true;
  } });
  if (!files.mimetype || strFromU8(files.mimetype) !== "application/hwp+zip") throw new Error("한글(hwpx) 파일을 열 수 없어요.");
  return files;
}

// 양식 파일에서 점검표 구조 읽기
export function parseChecklist(file: Uint8Array): ChecklistSpec {
  let files: Record<string, Uint8Array>;
  try {
    files = openHwpx(file);
  } catch (error) {
    if (error instanceof Error && error.message.includes("너무 커요")) throw error;
    throw new Error("한글(hwpx) 파일을 열 수 없습니다. 한글에서 ‘다른 이름으로 저장 → HWPX’로 저장한 파일인지 확인해 주세요.");
  }
  const secs = sectionNames(files);
  if (!secs.length) throw new Error("한글(hwpx) 문서 내용을 찾지 못했습니다.");
  for (const section of secs) {
    const xml = strFromU8(files[section]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("지원하지 않는 한글(hwpx) 문서예요.");
    const first = elements(xml, "hp:tbl", 0, xml.length, false)[0];
    if (!first) continue;
    const spec = specOfTable(cellsOf(xml, first));
    if (spec && spec.items.length <= 200 && spec.options.length <= 12 && spec.texts.length <= 8) return { section, table: 0, ...spec, taggedAnswers: true };
    break;
  }
  throw new Error("점검표 표를 찾지 못했습니다. ‘적정·부적정’처럼 고르는 칸 머리글이 있는 표가 필요합니다.");
}

// ───────── 채우기 ─────────
const PARA_STYLE_REF = /(\sparaPrIDRef=)(["'])(\d+)\2/;
const PARA_STYLE_ID = /(\sid=)(["'])(\d+)\2/;
const HORIZONTAL_ALIGN = /(<hh:align\b[^>]*?\shorizontal=)(["'])([^"']+)\2/;

function prepareCheckStyles(header: string) {
  const styles = new Map<string, string>();
  let maxId = -1;
  for (const span of elements(header, "hh:paraPr")) {
    const style = header.slice(span.start, span.end);
    const id = style.slice(0, style.indexOf(">")).match(PARA_STYLE_ID)?.[3];
    if (id === undefined) continue;
    styles.set(id, style);
    maxId = Math.max(maxId, Number(id));
  }
  return () => {
    const added = new Map<string, { id: string; style: string }>();
    return {
      center(id: string) {
        const cached = added.get(id);
        if (cached) return cached.id;
        const style = styles.get(id);
        const align = style?.match(HORIZONTAL_ALIGN)?.[3];
        if (!style || !align || align === "CENTER") return id;
        // 메모 등 다른 문단과 공유하는 원본 서식은 수정하지 않음
        const newId = String(maxId + 1 + added.size);
        added.set(id, { id: newId, style: style.replace(PARA_STYLE_ID, (_, attr, quote) => `${attr}${quote}${newId}${quote}`)
          .replace(HORIZONTAL_ALIGN, "$1$2CENTER$2") });
        return newId;
      },
      header() {
        if (!added.size) return null;
        return header.replace(/<hh:paraProperties\b[^>]*>/, (tag) =>
          tag.replace(/(\sitemCnt=)(["'])\d+\2/, (_, attr, quote) => `${attr}${quote}${styles.size + added.size}${quote}`))
          .replace("</hh:paraProperties>", [...added.values()].map(({ style }) => style).join("") + "</hh:paraProperties>");
      },
    };
  };
}

// 문단(hp:p) 안 첫 글자 묶음(run)에 글자를 넣음. 줄 배치 정보(linesegarray)는 지워 한글이 다시 계산하게 함
function putText(cellXml: string, value: string, center?: (id: string) => string): string {
  const p = elements(cellXml, "hp:p")[0];
  if (!p) return cellXml;
  let para = stripLineSegments(cellXml.slice(p.start, p.end));
  if (center) para = para.replace(/^<hp:p\b[^>]*>/, (tag) =>
    tag.replace(PARA_STYLE_REF, (_, attr, quote, id) => `${attr}${quote}${center(id)}${quote}`));
  const t = `<hp:t>${encode(value)}</hp:t>`;
  const run = para.match(/<hp:run\b[^>]*?(\/?)>/);
  if (!run) para = para.replace(/<\/hp:p>$/, `<hp:run charPrIDRef="0">${t}</hp:run></hp:p>`);
  else if (run[1] === "/") para = para.replace(run[0], `${run[0].slice(0, -2)}>${t}</hp:run>`);
  else {
    // 이미 run 이 있으면 그 run 끝에 덧붙임 (빈 칸이면 보통 글자가 없음)
    const end = para.indexOf("</hp:run>", para.indexOf(run[0]));
    para = para.slice(0, end) + t + para.slice(end);
  }
  return cellXml.slice(0, p.start) + para + cellXml.slice(p.end);
}

export type FillInfo = { name: string; date: Date | null; values: Record<string, string>; answers: ChecklistAnswers };

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const koreanDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" });
const NAME_LABELS = /^(단체명|점검지명|대상지명|점검지|대상지|업소명|시설명|기관명|사업장명|업체명|상호|상호명)$/;
const DATE_LABELS = /^(점검일|점검일자|점검일시|점검날짜)$/;
const stripLineSegments = (xml: string) => xml.replace(/<hp:linesegarray\b[^>]*\/>|<hp:linesegarray\b[^>]*>[\s\S]*?<\/hp:linesegarray>/g, "");

// 표 밖 문장의 '단 체 명 :      ' 같은 빈 칸 채우기
function fillLabels(xml: string, info: FillInfo, tables: Span[]): string {
  const values = new Map(Object.entries(info.values).map(([k, v]) => [norm(k), v]));
  const inTable = (p: number) => tables.some((t) => p > t.start && p < t.end);
  let res = "";
  let last = 0;
  const touched: number[] = []; // 바뀐 글자의 결과 위치
  for (const m of xml.matchAll(/<hp:t(\s[^>]*)?>([^<]*)<\/hp:t>/g)) {
    const at = m.index!;
    if (inTable(at) || !m[2].includes(":")) continue;
    const text = fillLine(decode(m[2]), info, values);
    if (text === null) continue;
    res += xml.slice(last, at);
    touched.push(res.length);
    res += `<hp:t${m[1] ?? ""}>${encode(text)}</hp:t>`;
    last = at + m[0].length;
  }
  res += xml.slice(last);
  // 글자가 바뀐 문단의 줄 배치 정보(linesegarray)는 지워 한글이 다시 계산하게 함
  for (const at of touched.reverse()) {
    const pEnd = res.indexOf("</hp:p>", at);
    if (pEnd >= 0) res = res.slice(0, at) + stripLineSegments(res.slice(at, pEnd)) + res.slice(pEnd);
  }
  return res;
}

// 한 줄 안의 '이름 :   ' 칸들을 채움. 바뀐 게 없으면 null
function fillLine(line: string, info: FillInfo, values: Map<string, string>): string | null {
  let changed = false;
  const text = line.replace(
    /([가-힣](?: ?[가-힣]){1,9})(\s*:)([^:❍○●◦□■▪※]*?)(\s*)(?=[❍○●◦□■▪※]|[가-힣](?: ?[가-힣]){1,9}\s*:|$)/g,
    (m, label: string, colon: string, rest: string, gap: string) => {
      const key = norm(label);
      const put = (v: string) => {
        changed = true;
        // 원래 빈칸 길이만큼 자리를 맞춤 (한글은 두 칸으로 셈)
        const w = [...v].reduce((n, ch) => n + (ch.charCodeAt(0) > 0xff ? 2 : 1), 0) + 1;
        return `${label}${colon} ${v}${" ".repeat(Math.max(gap ? 2 : 0, rest.length + gap.length - w))}`;
      };
      if (DATE_LABELS.test(key)) {
        if (!info.date || !Number.isFinite(info.date.getTime()) || !/^[\d.\s()년월일]*$/.test(rest)) return m;
        const parts = Object.fromEntries(koreanDate.formatToParts(info.date).map(({ type, value }) => [type, Number(value)]));
        const { year, month, day } = parts;
        return put(`${year}. ${month}. ${day}.(${DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]})`);
      }
      if (rest.trim()) return m; // 이미 적힌 칸은 그대로
      const v = NAME_LABELS.test(key) && info.name.trim() ? info.name : values.get(key);
      return v?.trim() ? put(v.replace(/\s+/g, " ").trim()) : m;
    },
  );
  return changed ? text : null;
}

// 양식 파일 한 부를 점검지 하나의 답으로 채운 새 hwpx
export function fillChecklist(template: Uint8Array, spec: ChecklistSpec, info: FillInfo): Uint8Array {
  return prepareChecklist(template, spec)(info);
}

export function prepareChecklist(template: Uint8Array, spec: ChecklistSpec) {
  const original = openHwpx(template);
  const headerPath = "Contents/header.xml";
  const newCheckStyles = prepareCheckStyles(original[headerPath] ? strFromU8(original[headerPath]) : "");
  const sections = sectionNames(original).map((section) => ({ section, xml: strFromU8(original[section]) }));
  const source = sections.find((p) => p.section === spec.section)?.xml;
  const tbl = source && elements(source, "hp:tbl", 0, source.length, false)[spec.table];
  if (!source || !tbl) throw new Error("다운로드할 점검표와 저장된 양식 구조가 일치하지 않아요.");
  const cells = new Map(cellsOf(source, tbl).map((c) => [`${c.row}:${c.col}`, c]));
  return (info: FillInfo): Uint8Array => {
    const files = { ...original };
    const checkStyles = newCheckStyles();
    for (const { section, xml: before } of sections) {
      let xml = before;
      if (section === spec.section) {
        const edits: { cell: Cell; value: string; center?: (id: string) => string }[] = [];
        for (const item of spec.items) {
          const a = info.answers[item.id];
          if (!a) continue;
          const at = (col: number) => cells.get(`${item.row}:${col}`);
          const opt = spec.options.find((o) => o.label === a.o);
          const oc = opt && at(opt.col);
          if (oc) edits.push({ cell: oc, value: CHECK_MARK, center: checkStyles.center });
          for (const tc of spec.texts) {
            const v = a.t?.[tc.label]?.replace(/\s+/g, " ").trim();
            const c = v && at(tc.col);
            if (c && v) edits.push({ cell: c, value: v });
          }
        }
        // 뒤에서부터 바꿔야 앞쪽 위치가 안 밀림
        for (const { cell, value, center } of edits.sort((a, b) => b.cell.start - a.cell.start)) {
          xml = xml.slice(0, cell.start) + putText(xml.slice(cell.start, cell.end), value, center) + xml.slice(cell.end);
        }
      }
      xml = fillLabels(xml, info, elements(xml, "hp:tbl", 0, xml.length, false));
      if (xml !== before) files[section] = strToU8(xml);
    }
    const header = checkStyles.header();
    if (header) files[headerPath] = strToU8(header);
    // mimetype 은 압축 없이 맨 앞에 (hwpx 규칙)
    const ordered: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { mimetype: [files.mimetype, { level: 0 }] };
    for (const [k, v] of Object.entries(files)) if (k !== "mimetype") ordered[k] = v;
    return zipSync(ordered);
  };
}

// 저장 전에 답을 양식에 맞게 정리 (없는 항목·칸은 버림)
export function cleanAnswers(spec: ChecklistSpec, input: unknown, max = 500): ChecklistAnswers {
  const out: ChecklistAnswers = {};
  if (!input || typeof input !== "object") return out;
  for (const item of spec.items) {
    const a = (input as Record<string, ChecklistAnswer>)[item.id];
    if (!a || typeof a !== "object") continue;
    const o = typeof a.o === "string" && spec.options.some((x) => x.label === a.o) ? a.o : undefined;
    const t: Record<string, string> = {};
    for (const tc of spec.texts) {
      const v = a.t?.[tc.label];
      if (typeof v === "string" && v.trim()) t[tc.label] = v.trim().slice(0, max);
    }
    if (o || Object.keys(t).length) out[item.id] = { ...(o ? { o } : {}), ...(Object.keys(t).length ? { t } : {}) };
  }
  return out;
}

// 교체된 양식에서 같은 줄 번호가 다른 항목을 가리킬 때 답을 섞지 않습니다.
const itemKey = (item: ChecklistItem) => JSON.stringify([item.field, item.label]);
type StoredAnswers = Record<string, ChecklistAnswer & { k: string }>;

export function stampAnswers(spec: ChecklistSpec, input: unknown): StoredAnswers {
  const clean = cleanAnswers(spec, input);
  const stored: StoredAnswers = {};
  for (const item of spec.items) if (clean[item.id]) stored[item.id] = { ...clean[item.id], k: itemKey(item) };
  return stored;
}

export function compatibleAnswers(spec: ChecklistSpec, input: unknown): ChecklistAnswers {
  if (!input || typeof input !== "object") return {};
  const kept = Object.fromEntries(spec.items.flatMap((item) => {
    const answer = (input as StoredAnswers)[item.id];
    return answer && (answer.k === itemKey(item) || (!spec.taggedAnswers && answer.k === undefined)) ? [[item.id, answer]] : [];
  }));
  return cleanAnswers(spec, kept);
}
