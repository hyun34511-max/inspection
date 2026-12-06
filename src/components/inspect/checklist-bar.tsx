"use client";
import { useRef, useState } from "react";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";

export function ChecklistBar({ roundId, template, locked, onChange }: {
  roundId: string; template: ChecklistTemplate | null; locked: boolean; onChange: (template: ChecklistTemplate) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file?: File) {
    if (!file || busy) return;
    setError("");
    if (/\.hwp$/i.test(file.name)) return setError("한글에서 HWPX로 저장해 올려 주세요.");
    if (!/\.hwpx$/i.test(file.name)) return setError("HWPX 파일만 올릴 수 있어요.");
    if (file.size > 10 * 1024 * 1024) return setError("점검표 양식은 10MB까지 올릴 수 있어요.");
    const body = new FormData();
    body.set("roundId", roundId);
    if (template) body.set("version", template.version);
    body.set("file", file);
    setBusy(true);
    try {
      const response = await fetch("/api/checklist", { method: "POST", body });
      const info = await response.json();
      if (!response.ok) throw new Error(info.error ?? "양식을 올리지 못했어요.");
      onChange(info as ChecklistTemplate);
    } catch (e) {
      setError(e instanceof Error ? e.message : "양식을 올리지 못했어요. 다시 시도해 주세요.");
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="shrink-0 font-semibold text-gray-800">점검표 양식</span>
        {template && <span className="min-w-0 break-all text-gray-600" aria-live="polite">
          {template.fileName} · 항목 {template.spec.items.length}개 ({template.spec.options.map(({ label }) => label).join("·")})
        </span>}
        {!locked && <>
          <button type="button" onClick={() => input.current?.click()} disabled={busy}
            className="min-h-9 rounded-full border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-60">
            {busy ? "읽는 중…" : template ? "양식 바꾸기" : "양식 올리기 (hwpx)"}
          </button>
          <input ref={input} type="file" accept=".hwpx,.hwp" className="hidden" aria-label="점검표 양식 파일 선택"
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void upload(file); }} />
        </>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
