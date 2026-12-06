"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { STATUS_META, STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";
import { ResultForm } from "./result-form";
import { ChecklistBar } from "./checklist-bar";
import type { ChecklistAnswers, ChecklistTemplate } from "@/lib/checklist/hwpx";

export type InspectResult = { resultText: string; note: string; inspectedAt: string; photos: string[]; checklist?: ChecklistAnswers };
export type InspectTarget = { id: string; rowNo: number | null; name: string | null; address: string | null; status: TargetStatus; result: InspectResult | null };

// 점검 결과 입력: 왼쪽 대상지 목록 + 오른쪽 입력 패널 (휴대폰에서는 목록 → 전체 화면 입력)
export function InspectView({ roundId, roundName, locked, targets, template, initialId, backTo = null, closeMapInspection }: { roundId: string; roundName: string; locked: boolean; targets: InspectTarget[]; template: ChecklistTemplate | null; initialId: string | null; backTo?: string | null; closeMapInspection?: (saved: boolean) => void }) {
  const router = useRouter();
  const returnsToMap = Boolean(closeMapInspection || backTo);
  const [saved, setSaved] = useState<string | null>(null);
  const [replacement, setReplacement] = useState<{ roundId: string; template: ChecklistTemplate | null } | null>(null);
  const activeTemplate = replacement?.roundId === roundId ? replacement.template : template;
  const checklistBar = <ChecklistBar roundId={roundId} template={activeTemplate} locked={locked} onChange={(next) => {
    setReplacement({ roundId, template: next });
    if (!next) router.refresh();
  }} />;
  const [selId, setSelId] = useState<string | null>(targets.some((t) => t.id === initialId) ? initialId : null);
  const [q, setQ] = useState("");
  const [statuses, setStatuses] = useState<Set<TargetStatus>>(() => new Set(STATUS_ORDER));
  const counts = useMemo(() => {
    const c: Record<TargetStatus, number> = { done: 0, incomplete: 0, on_hold: 0 };
    for (const t of targets) c[t.status]++;
    return c;
  }, [targets]);
  const listed = useMemo(() => {
    const s = q.trim().toLowerCase();
    return targets.filter((t) => statuses.has(t.status) && (!s || `${t.name ?? ""} ${t.address ?? ""}`.toLowerCase().includes(s)));
  }, [targets, statuses, q]);
  const sel = targets.find((t) => t.id === selId) ?? null;

  function choose(id: string | null) {
    setSelId(id);
    if (id) setSaved(null);
    // 새로고침해도 같은 대상지가 열리도록 주소에 남김
    try {
      const params = new URLSearchParams();
      if (id) params.set("id", id);
      if (returnsToMap) params.set("from", "map");
      window.history.replaceState(null, "", params.size ? `/inspect?${params}` : "/inspect");
    } catch {
      // 주소를 못 바꾸는 환경(미리보기 등)에서는 넘어감
    }
    window.scrollTo(0, 0);
  }
  function toggleStatus(s: TargetStatus) {
    const next = new Set(statuses);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setStatuses(next);
  }

  if (targets.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검 결과 입력</h1>
        {checklistBar}
        <p className="mt-2 text-sm text-gray-500"><b className="text-blue-600">{roundName}</b> 회차에 등록된 대상지가 없습니다. 상단 ‘엑셀 업로드’로 대상지를 올려 주세요.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className={sel ? "hidden md:block" : ""}>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검 결과 입력</h1>
        <p className="mt-1 text-sm text-gray-500">
          <b className="text-blue-600">{roundName}</b> · 대상지를 고르고 상태·결과·사진을 입력하세요.
          {locked && <span className="ml-1 text-red-700">잠긴 회차라 조회만 할 수 있습니다.</span>}
        </p>
        {checklistBar}
      </div>

      {saved && !sel && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}
      <div className="grid gap-3 md:h-[calc(100vh-12.5rem)] md:min-h-[28rem] md:grid-cols-[20rem_1fr]">
        <aside aria-label="대상지 목록" className={`${sel ? "hidden" : "flex"} min-h-0 flex-col rounded-2xl border border-gray-200/70 bg-white shadow-card md:flex`}>
          <div className="space-y-2 border-b border-gray-100 p-3">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="대상지명·주소 검색" aria-label="대상지 검색"
              className="w-full rounded-full border border-transparent bg-gray-100 px-4 py-2 text-base outline-none focus:border-blue-400 focus:bg-white md:text-sm" />
            <div className="flex flex-wrap gap-1.5" aria-label="상태 필터">
              {STATUS_ORDER.map((s) => {
                const on = statuses.has(s);
                return (
                  <button key={s} type="button" aria-pressed={on} onClick={() => toggleStatus(s)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? "border-gray-400 bg-white font-semibold text-gray-900" : "border-gray-200 bg-gray-50 text-gray-400 line-through"}`}>
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_META[s].color, opacity: on ? 1 : 0.35 }} />
                    {STATUS_META[s].label} {counts[s].toLocaleString()}
                  </button>
                );
              })}
            </div>
          </div>
          <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto">
            {listed.map((t) => {
              const m = STATUS_META[t.status];
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => choose(t.id)} aria-current={t.id === selId ? "true" : undefined}
                    className={`block w-full px-3 py-2.5 text-left hover:bg-gray-50 ${t.id === selId ? "bg-blue-50" : ""}`}>
                    <span className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ background: m.color }}>{m.label}</span>
                      <span className="truncate text-sm font-medium">{t.name || "(이름 없음)"}</span>
                      {t.result && t.result.photos.length > 0 && <span className="shrink-0 text-[11px] text-gray-500">사진 {t.result.photos.length}</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-gray-500">{t.address || "주소 없음"}</span>
                  </button>
                </li>
              );
            })}
            {listed.length === 0 && <li className="px-3 py-6 text-center text-sm text-gray-500">조건에 맞는 대상지가 없습니다.</li>}
          </ul>
        </aside>

        <section aria-label="결과 입력" className={`${sel ? "block" : "hidden"} min-h-0 overflow-y-auto rounded-2xl border border-gray-200/70 bg-white shadow-card md:block`}>
          {sel ? (
            <ResultForm key={sel.id} target={sel} locked={locked} template={activeTemplate} savedTemplate={template} mobileTemplateBar={checklistBar} backLabel={returnsToMap ? "← 지도로" : "← 목록"} onBack={() => {
              if (closeMapInspection) return closeMapInspection(false);
              if (backTo) return router.push(backTo);
              choose(null);
            }}
              onSaved={(at) => {
                // 저장하면 입력 화면을 닫음: 지도에서 왔으면 지도로, 아니면 목록으로
                if (closeMapInspection) return closeMapInspection(true);
                router.refresh();
                if (backTo) return router.push(backTo);
                choose(null);
                setSaved(`‘${sel.name || "(이름 없음)"}’ 저장했습니다 · ${at}`);
              }} />
          ) : (
            <p className="flex h-full items-center justify-center p-6 text-sm text-gray-500">왼쪽 목록에서 대상지를 고르세요.</p>
          )}
        </section>
      </div>
    </div>
  );
}
