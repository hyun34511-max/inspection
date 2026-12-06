"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { InspectTarget } from "@/components/inspect/inspect-view";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";
import { inspectionBundle } from "@/lib/local/store";
import { useApp } from "@/components/app-frame";

type Round = { roundId: string; roundName: string };
type InspectionData = { roundId: string; locked: boolean; targets: InspectTarget[]; template: ChecklistTemplate | null };
const InspectView = dynamic(() => import("@/components/inspect/inspect-view").then((m) => m.InspectView), {
  loading: () => <p role="status" className="text-sm text-gray-600">점검 결과 입력 화면을 여는 중…</p>,
});

export function MapInspectionLayout({ children, roundId, roundName }: Round & { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isInspecting = pathname === "/inspect";
  const refreshOnReturn = useRef(false);

  useEffect(() => {
    if (isInspecting || !refreshOnReturn.current) return;
    refreshOnReturn.current = false;
    router.refresh();
  }, [isInspecting, router]);

  function closeInspection(saved: boolean) {
    if (window.location.pathname !== "/inspect") {
      // 저장 응답을 기다리는 동안 이미 화면을 떠난 경우에는 이동하지 않습니다.
      if (saved) router.refresh();
      return;
    }
    refreshOnReturn.current ||= saved;
    router.back();
  }

  return (
    <>
      <div hidden={isInspecting}>{children}</div>
      {isInspecting && <MapInspection roundId={roundId} roundName={roundName} onClose={closeInspection} />}
    </>
  );
}

function MapInspection({ roundId, roundName, onClose }: Round & { onClose: (saved: boolean) => void }) {
  const id = useSearchParams().get("id");
  const { revision } = useApp();
  const [data, setData] = useState<InspectionData | null | undefined>();

  useEffect(() => {
    const controller = new AbortController();
    window.scrollTo(0, 0);
    async function load() {
      try {
        const result = await inspectionBundle(roundId);
        if (controller.signal.aborted) return;
        if (!result) throw new Error();
        setData({ roundId, locked: result.locked, targets: result.targets, template: result.template });
      } catch {
        if (!controller.signal.aborted) setData(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [roundId, revision]);

  if (data?.targets.some((target) => target.id === id)) return <InspectView roundId={roundId} roundName={roundName} locked={data.locked} targets={data.targets} template={data.template} initialId={id} closeMapInspection={onClose} />;

  return (
    <div className="space-y-3">
      <button type="button" onClick={() => onClose(false)} className="rounded-xl px-2 py-1 text-sm text-blue-700 hover:bg-blue-50">← 지도로</button>
      {data === undefined ? <p role="status" className="text-sm text-gray-600">점검 결과를 불러오는 중…</p>
        : <p role="alert" className="text-sm text-red-700">점검 결과를 불러오지 못했어요. 지도로 돌아가 다시 열어 주세요.</p>}
    </div>
  );
}
