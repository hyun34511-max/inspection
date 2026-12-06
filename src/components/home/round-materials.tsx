"use client";
import { useState } from "react";
import { ChecklistBar } from "@/components/inspect/checklist-bar";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";

export function RoundMaterials({ roundId, locked, template: initial }: { roundId: string; locked: boolean; template: ChecklistTemplate | null }) {
  const [template, setTemplate] = useState(initial);
  return (
    <section aria-label="점검표 양식 업로드" className="space-y-3 rounded-2xl border border-gray-200/70 bg-white p-4 shadow-card md:p-5">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-ink">점검표 양식 업로드</h2>
        <p className="mt-1 text-sm text-gray-600">현장에 나가기 전에 한글 점검표(hwpx)를 이 회차에 올려 두세요.</p>
      </div>
      <ChecklistBar roundId={roundId} template={template} locked={locked} onChange={setTemplate} />
    </section>
  );
}
