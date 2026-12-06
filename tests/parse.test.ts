import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as XLSX from "@e965/xlsx";
import { detectHeaderRow, suggestColumns, toRecords } from "../src/lib/excel/parse";
import { cleanAddress, fallbackForms } from "../src/lib/geocode/clean";

describe("제목줄 찾기", () => {
  it("맨 위에 제목과 빈 줄이 있어도 실제 제목줄을 찾는다", () => {
    const rows = [
      ["2026년 하반기 위생점검 대상 목록"],
      [],
      ["연번", "업소명", "소재지(도로명)", "전화번호"],
      [1, "행복식당", "서울특별시 종로구 세종대로 209", "02-123"],
    ];
    expect(detectHeaderRow(rows)).toBe(2);
  });
  it("첫 줄이 제목줄이면 0", () => {
    expect(detectHeaderRow([["상호", "주소"], ["a", "서울 종로구 세종대로 209"]])).toBe(0);
  });
});

describe("열 자동 인식", () => {
  it("배포 양식의 열을 주소·대상지명·관리번호로 고른다", () => {
    const book = XLSX.read(readFileSync("public/upload-template.xlsx"));
    const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets["업로드용"], { header: 1, raw: false, defval: "" });
    const { headers, records } = toRecords(rows, 0);
    expect(headers).toEqual(["관리번호", "대상지명", "행정동", "주소"]);
    expect(suggestColumns(headers, records)).toEqual({ address: "주소", addressAlt: null, name: "대상지명", key: "관리번호" });
    expect(book.SheetNames).toEqual(["업로드용", "시험 안내"]);
  });
  it("도로명주소·지번주소·업소명·관리번호를 고른다", () => {
    const { headers, records } = toRecords([["관리번호", "업소명", "도로명주소", "지번주소"], ["A1", "가게", "서울 종로구 세종대로 209", "서울 종로구 세종로 1-68"]], 0);
    expect(suggestColumns(headers, records)).toEqual({ address: "도로명주소", addressAlt: "지번주소", name: "업소명", key: "관리번호" });
  });
  it("열 이름에 단서가 없으면 값 모양으로 주소 열을 찾는다", () => {
    const rows = [["A", "B"], ["가게1", "서울 종로구 세종대로 209"], ["가게2", "부산 해운대구 해운대로 264"]];
    const { headers, records } = toRecords(rows, 0);
    expect(suggestColumns(headers, records).address).toBe("B");
  });
  it("같은 이름·빈 이름 열을 구분하고 빈 행은 건너뛴다", () => {
    const r = toRecords([["주소", "", "주소"], ["x", "y", "z"], ["", "", ""], ["p", "", ""]], 0);
    expect(r.headers).toEqual(["주소", "열2", "주소_2"]);
    expect(r.records).toHaveLength(2);
    expect(r.rowNos).toEqual([2, 4]);
  });
});

describe("주소 정리", () => {
  it("괄호 설명과 공백을 정리한다", () => {
    expect(cleanAddress("  서울특별시 강남구  테헤란로 152 (역삼동, 강남파이낸스센터) ")).toBe("서울특별시 강남구 테헤란로 152");
  });
  it("층·호를 뗀 짧은 형태를 만든다", () => {
    expect(fallbackForms("서울 강남구 테헤란로 152, 3층 301호")).toContain("서울 강남구 테헤란로 152");
    expect(fallbackForms("경기도 수원시 팔달구 효원로 1 2층")).toContain("경기도 수원시 팔달구 효원로 1");
  });
});
