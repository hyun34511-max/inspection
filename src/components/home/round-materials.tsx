"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChecklistBar } from "@/components/inspect/checklist-bar";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";
import { ExcelPick, TemplateDownload } from "./excel-pick";

export function RoundMaterials({ roundId, locked, template: initial }: { roundId: string; locked: boolean; template: ChecklistTemplate | null }) {
  const router = useRouter();
  const [template, setTemplate] = useState(initial);
  return (
    <section className="space-y-3 rounded-2xl border border-gray-200/70 bg-white p-4 shadow-card md:p-5">
      <div>
        <h2 className="font-extrabold tracking-tight text-ink">이번 회차 자료</h2>
        <p className="mt-1 text-sm text-gray-600">엑셀을 다시 올리면 이 회차의 점검지와 점검 결과가 새 파일로 바뀝니다. 점검표 양식은 현장에 나가기 전에 올려 두세요.</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <TemplateDownload />
        <ExcelPick label="점검지 다시 올리기" disabled={locked} title={locked ? "잠긴 회차입니다" : undefined} />
      </div>
      <ChecklistBar roundId={roundId} template={template} locked={locked} onChange={(next) => {
        setTemplate(next);
        router.refresh();
      }} />
    </section>
  );
}
