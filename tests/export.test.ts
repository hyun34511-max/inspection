import { describe, expect, it } from "vitest";
import { photoNames, safeName, sheetRows, type ExportRow } from "@/lib/export/build";

const row = (name: string | null, n: number, rowNo = 1): ExportRow => ({ rowNo, name, raw: { 주소: "a" }, status: "done", resultText: "", note: "", inspectedAt: null, photos: Array.from({ length: n }, (_, i) => `p${i}`) });

describe("photoNames", () => {
  it("1장이면 점검지명.jpg, 여러 장이면 1,2,3", () => {
    expect(photoNames([row("임동", 1), row("용봉동", 3)])).toEqual([["임동.jpg"], ["용봉동1.jpg", "용봉동2.jpg", "용봉동3.jpg"]]);
  });
  it("사진 없으면 빈 목록", () => expect(photoNames([row("a", 0)])).toEqual([[]]));
  it("이름이 겹치면 두 번째에 엑셀 행 번호", () => {
    expect(photoNames([row("센터", 1, 3), row("센터", 2, 9)])).toEqual([["센터.jpg"], ["센터(엑셀 9행)1.jpg", "센터(엑셀 9행)2.jpg"]]);
  });
  it("파일명에 못 쓰는 글자 바꿈", () => expect(safeName('a/b:c*?"<>|d. ')).toBe("a_b_c_d"));
  it("이름 없으면 행 번호", () => expect(photoNames([row(null, 1, 7)])).toEqual([["7행.jpg"]]));
});

describe("sheetRows", () => {
  it("원본에 같은 이름 열이 있으면 그 칸에 채움", () => {
    const d = { roundName: "r", headers: ["주소", "점검상태", "담당자"], rows: [{ ...row("임동", 1), raw: { 주소: "a", 점검상태: "미점검", 담당자: "홍" } }] };
    const r = sheetRows(d);
    expect(r[0]).toEqual(["주소", "점검상태", "담당자", "점검결과", "점검일시", "사진 수"]);
    expect(r[1]).toEqual(["a", "완료", "홍", "", "", 1]);
  });
  it("원본에 '점검일자' 열이 있으면 그 칸에 점검일시를 채움", () => {
    const d = { roundName: "r", headers: ["주소", "점검일자"], rows: [{ ...row("임동", 0), inspectedAt: "2026-12-06T01:40:00Z", raw: { 주소: "a", 점검일자: "" } }] };
    const r = sheetRows(d);
    expect(r[0]).toEqual(["주소", "점검일자", "점검상태", "점검결과", "사진 수"]);
    expect(String(r[1][1])).toMatch(/^2026-12-06 \d{2}:40$/);
  });
  it("원본의 특이사항 열은 결과 파일에 넣지 않음", () => {
    const d = { roundName: "r", headers: ["주소", "특이사항"], rows: [{ ...row("임동", 0), raw: { 주소: "a", 특이사항: "메모" }, note: "메모" }] };
    expect(sheetRows(d)[0]).toEqual(["주소", "점검상태", "점검결과", "점검일시", "사진 수"]);
  });
  it("원본 열 + 결과 열", () => {
    const r = sheetRows({ roundName: "r", headers: ["주소"], rows: [row("임동", 2)] }, );
    expect(r[0]).toEqual(["주소", "점검상태", "점검결과", "점검일시", "사진 수"]);
    expect(r[1]).toEqual(["a", "완료", "", "", 2]);
  });
});
