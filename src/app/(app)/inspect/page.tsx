"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-frame";
import { InspectView, type InspectTarget } from "@/components/inspect/inspect-view";
import { RouteLoading } from "@/components/route-loading";
import { inspectionBundle } from "@/lib/local/store";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";

type Bundle = { roundId: string; locked: boolean; targets: InspectTarget[]; template: ChecklistTemplate | null };

export default function InspectPage() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <InspectScreen />
    </Suspense>
  );
}

function InspectScreen() {
  const params = useSearchParams();
  const id = params.get("id");
  const from = params.get("from");
  const { current, revision } = useApp();
  const [data, setData] = useState<Bundle | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    if (!current) return;
    inspectionBundle(current.id)
      .then((bundle) => {
        if (dead) return;
        if (!bundle) return setError("점검 회차를 찾지 못했습니다.");
        setData({ roundId: current.id, ...bundle });
        setError(null);
      })
      .catch((reason: unknown) => { if (!dead) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { dead = true; };
  }, [current, revision]);

  if (!current) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검 결과 입력</h1>
        <p className="mt-2 text-sm text-gray-500">아직 점검 회차가 없습니다. <Link href="/" className="font-semibold text-blue-700 underline">점검 준비</Link>에서 회차를 만들어 주세요.</p>
      </div>
    );
  }
  if (error) return <p role="alert" className="text-sm text-red-700">점검지를 불러오지 못했습니다. ({error})</p>;
  if (!data || data.roundId !== current.id) return <RouteLoading />;
  return <InspectView key={current.id} roundId={current.id} roundName={current.name} locked={data.locked} targets={data.targets} template={data.template} initialId={id} backTo={from === "map" ? "/map" : null} />;
}
