"use client";
import { useState } from "react";
import { useBeginUpload } from "@/components/upload/upload-button";

const pickClass = "relative inline-flex min-h-9 items-center overflow-hidden rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink-soft focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-700";

// 안드로이드는 숨긴 input.click() 과 확장자만 적은 accept 로 저장소를 못 엽니다.
// 버튼 위에 투명한 파일 입력을 겹치고, 고른 뒤 확장자를 확인합니다.
export function ExcelPick({ label, disabled, title }: { label: string; disabled?: boolean; title?: string }) {
  const begin = useBeginUpload();
  const [error, setError] = useState("");

  function choose(file?: File) {
    if (!file || disabled) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      setError("엑셀 파일(.xlsx, .xls, .csv)만 올릴 수 있어요.");
      return;
    }
    setError("");
    begin?.(file);
  }

  return (
    <div className="space-y-1.5">
      <label title={title} className={`${pickClass} ${disabled ? "pointer-events-none bg-gray-300" : "cursor-pointer"}`}>
        {label}
        <input type="file" accept="*/*" disabled={disabled} aria-label="엑셀 파일 선택"
          className="absolute inset-0 z-10 block w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          style={{ fontSize: "100px" }}
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; choose(file); }} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function TemplateDownload() {
  return (
    <a href="/upload-template.xlsx" download="엑셀 업로드 양식.xlsx"
      className="inline-flex min-h-9 items-center rounded-full border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
      엑셀 양식 다운로드
    </a>
  );
}
