"use client";
import { useState } from "react";
import { ChecklistBar } from "@/components/inspect/checklist-bar";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";

export function RoundMaterials({ roundId, locked, template: initial }: { roundId: string; locked: boolean; template: ChecklistTemplate | null }) {
  const [template, setTemplate] = useState(initial);
  return (
    <section aria-label="점검표 양식 업로드" className="rounded-2xl border border-gray-200/70 bg-white px-4 py-3 shadow-card md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-extrabold tracking-tight text-ink">점검표 양식 업로드</h2>
        <ChecklistBar roundId={roundId} template={template} locked={locked} onChange={setTemplate} />
      </div>
      <p className="mt-0.5 text-sm text-gray-600">
        현장에 나가기 전에 한글 점검표(hwpx)를 이 회차에 올려 두세요.
        {template && <span className="text-gray-800" aria-live="polite"> {template.fileName} · 항목 {template.spec.items.length}개 ({template.spec.options.map(({ label }) => label).join("·")})</span>}
      </p>
    </section>
  );
}
