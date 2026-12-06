import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { cleanAnswers, compatibleAnswers, fillChecklist, parseChecklist, stampAnswers, CHECK_MARK } from "@/lib/checklist/hwpx";
import { checklistNames, type ExportRow } from "@/lib/export/build";

const sample = new Uint8Array(readFileSync(new URL("./fixtures/checklist-sample.hwpx", import.meta.url)));
const sectionOf = (f: Uint8Array) => strFromU8(unzipSync(f)["Contents/section0.xml"]);
const cellOf = (xml: string, col: number, row: number) => {
  const cells = xml.split("<hp:tc ").slice(1);
  return (cells.find((x) => x.includes(`<hp:cellAddr colAddr="${col}" rowAddr="${row}"/>`)) ?? "").split("</hp:tc>")[0];
};
const cellText = (xml: string, col: number, row: number) => [...cellOf(xml, col, row).matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1]).join("");

describe("한글 점검표 양식", () => {
  const spec = parseChecklist(sample);

  it("선택지·글 칸·항목을 읽는다", () => {
    expect(spec.options.map((o) => o.label)).toEqual(["적정", "부적정", "해당없음"]);
    expect(spec.texts.map((t) => t.label)).toEqual(["시정사항", "비고"]);
    expect(spec.items).toHaveLength(10);
    expect(spec.items[0]).toMatchObject({ id: "r2", field: "사업추진현황", label: "① 사업계획서에 따른 정상추진 여부" });
    expect(spec.items[2].field).toBe("보조금집행기준준수여부 등");
    expect(spec.items[9]).toMatchObject({ id: "r11", label: "기타조치" });
  });

  it("고른 칸에 체크하고 글·단체명·점검일을 채운다", () => {
    const out = fillChecklist(sample, spec, {
      name: "북구 행복센터",
      date: new Date("2026-12-05T16:00:00Z"), // 한국 날짜로는 12월 6일
      values: { 사업명: "어르신 건강교실" },
      answers: { r2: { o: "적정" }, r3: { o: "부적정", t: { 시정사항: "승인 서류 보완 <필요>", 비고: "첨부 확인" } }, r11: { o: "해당없음" } },
    });
    const xml = sectionOf(out);
    expect(cellText(xml, 2, 2)).toBe(CHECK_MARK);
    expect(cellText(xml, 3, 2)).toBe("");
    expect(cellText(xml, 3, 3)).toBe(CHECK_MARK);
    expect(cellText(xml, 5, 3)).toBe("승인 서류 보완 &lt;필요&gt;");
    expect(cellText(xml, 6, 3)).toBe("첨부 확인");
    expect(cellOf(xml, 5, 3)).not.toContain("linesegarray");
    expect(cellOf(xml, 3, 2)).toBe(cellOf(sectionOf(sample), 3, 2));
    expect(cellText(xml, 4, 11)).toBe(CHECK_MARK);
    expect(xml).toMatch(/단 체 명 : 북구 행복센터 +❍ 사 업 명 : 어르신 건강교실/);
    expect(xml).toContain("점 검 일 : 2026. 12. 6.(일)");
    expect(xml).toContain("성명 :            (서명)"); // 모르는 칸은 그대로
    // 양식의 나머지 부분은 그대로
    const before = unzipSync(sample);
    const after = unzipSync(out);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    const oldStyles = strFromU8(before["Contents/header.xml"]);
    const newStyles = strFromU8(after["Contents/header.xml"]);
    const styleId = (cell: string) => cell.match(/<hp:p\b[^>]*\bparaPrIDRef="(\d+)"/)?.[1];
    const style = (header: string, id: string | undefined) => header.match(new RegExp(`<hh:paraPr id="${id}"[\\s\\S]*?</hh:paraPr>`))?.[0];
    for (const [col, row] of [[2, 2], [3, 3], [4, 11]]) {
      const oldId = styleId(cellOf(sectionOf(sample), col, row));
      const newId = styleId(cellOf(xml, col, row));
      expect(newId).not.toBe(oldId);
      expect(style(newStyles, newId)).toBe(style(oldStyles, oldId)?.replace(`id="${oldId}"`, `id="${newId}"`).replace('horizontal="JUSTIFY"', 'horizontal="CENTER"'));
      expect(style(newStyles, oldId)).toBe(style(oldStyles, oldId));
    }
    expect(styleId(cellOf(xml, 5, 3))).toBe(styleId(cellOf(sectionOf(sample), 5, 3)));
    expect(Number(newStyles.match(/<hh:paraProperties itemCnt="(\d+)"/)?.[1])).toBe([...newStyles.matchAll(/<hh:paraPr\b/g)].length);
    const header = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(header.getUint32(0, true)).toBe(0x04034b50);
    expect(header.getUint16(8, true)).toBe(0);
    expect(strFromU8(out.subarray(30, 30 + header.getUint16(26, true)))).toBe("mimetype");
  });

  it("답이 없으면 체크하지 않는다", () => {
    const xml = sectionOf(fillChecklist(sample, spec, { name: "", date: null, values: {}, answers: {} }));
    expect(xml.includes(CHECK_MARK)).toBe(false);
    expect(xml).toContain("점 검 일 : 2026.    .    .(   )");
  });

  it("양식에 없는 항목·선택지는 버린다", () => {
    expect(cleanAnswers(spec, { r2: { o: "적정", t: { 비고: " 메모 ", 엉뚱: "x" } }, r3: { o: "없는값" }, r99: { o: "적정" } })).toEqual({ r2: { o: "적정", t: { 비고: "메모" } } });
  });

  it("hwpx 가 아니면 알려 준다", () => {
    expect(() => parseChecklist(new Uint8Array([1, 2, 3]))).toThrow(/hwpx/);
  });

  it("양식을 바꿔 같은 행의 질문이 바뀌어도 답을 다른 칸에 넣지 않는다", () => {
    const input = stampAnswers(spec, { r2: { o: "적정" }, r3: { o: "부적정" } });
    const edited = { ...spec, items: spec.items.map((item) => item.id === "r2" ? { ...item, label: "다른 점검 항목" } : item) };
    expect(compatibleAnswers(edited, input)).toEqual({ r3: { o: "부적정" } });
  });

  it("첫 표에서 세로 쓰기용으로 떨어진 글자도 붙여 읽는다", () => {
    const archive = unzipSync(sample);
    const xml = sectionOf(sample).replace(/사 {2,}업/, "사 업");
    expect(xml).not.toBe(sectionOf(sample));
    archive["Contents/section0.xml"] = strToU8(xml);
    expect(parseChecklist(zipSync(archive)).items[0].field).toBe("사업추진현황");
  });

  it("이름이 겹치는 파일에 엑셀 행을 붙이고 긴 이름도 덮어쓰지 않는다", () => {
    const row = (name: string, rowNo: number): ExportRow => ({ name, rowNo, raw: {}, status: "incomplete", resultText: "", note: "", inspectedAt: null, photos: [] });
    expect(checklistNames([row("같은 이름", 2), row("같은 이름", 3)])).toEqual(["같은 이름.hwpx", "같은 이름(엑셀 3행).hwpx"]);
    const names = checklistNames([row("가".repeat(90), 2), row("가".repeat(90), 3)]);
    expect(names[1]).toMatch(/\(엑셀 3행\)\.hwpx$/);
    expect(new Set(names).size).toBe(2);
  });
});
