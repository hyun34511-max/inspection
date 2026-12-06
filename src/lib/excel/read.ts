"use client";
import type { Cell } from "./parse";

export type Workbook = { sheetNames: string[]; sheets: Record<string, Cell[][]> };

// .xlsx / .xls / .csv 를 읽어 시트별 2차원 배열로. 날짜·숫자는 엑셀에 보이는 모양 그대로 문자열로 가져옵니다.
export async function readWorkbook(file: File): Promise<Workbook> {
  const XLSX = await import("@e965/xlsx");
  const buf = new Uint8Array(await file.arrayBuffer());
  const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";
  let wb;
  if (isCsv) {
    // 한글 CSV 는 UTF-8 또는 EUC-KR(CP949) 인 경우가 많음. UTF-8 로 읽어 깨지면 EUC-KR 로 다시 읽음.
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder("euc-kr").decode(buf);
    }
    wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string", raw: true });
  } else {
    wb = XLSX.read(buf, { type: "array", cellDates: false });
  }
  const sheets: Record<string, Cell[][]> = {};
  for (const n of wb.SheetNames) {
    sheets[n] = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[n], { header: 1, raw: false, defval: "", blankrows: true });
  }
  return { sheetNames: wb.SheetNames, sheets };
}
