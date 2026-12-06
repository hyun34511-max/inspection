"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-frame";
import { TargetMap, type MapTarget } from "@/components/map/target-map";
import { MapInspectionLayout } from "@/components/map/map-inspection-layout";
import { RouteLoading } from "@/components/route-loading";
import { mapRows } from "@/lib/local/store";
import { publicEnv } from "@/lib/env";
import { STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";

export default function MapPage() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <MapScreen />
    </Suspense>
  );
}

function MapScreen() {
  const status = useSearchParams().get("status");
  const onlyStatus = STATUS_ORDER.includes(status as TargetStatus) ? (status as TargetStatus) : null;
  const { current, revision } = useApp();
  const [rows, setRows] = useState<{ roundId: string; targets: MapTarget[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    if (!current) return;
    mapRows(current.id)
      .then((targets) => { if (!dead) { setRows({ roundId: current.id, targets }); setError(null); } })
      .catch((reason: unknown) => { if (!dead) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { dead = true; };
  }, [current, revision]);

  if (!current) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검지 지도</h1>
        <p className="mt-2 text-sm text-gray-500">아직 점검 회차가 없습니다. <Link href="/" className="font-semibold text-blue-700 underline">점검 준비</Link>에서 회차를 만들어 주세요.</p>
      </div>
    );
  }
  if (error) return <p role="alert" className="text-sm text-red-700">점검지를 불러오지 못했습니다. ({error})</p>;
  if (!rows || rows.roundId !== current.id) return <RouteLoading />;

  return (
    <MapInspectionLayout key={current.id} roundId={current.id} roundName={current.name}>
      <TargetMap key={onlyStatus ?? ""} initialStatus={onlyStatus} roundId={current.id} roundName={current.name} targets={rows.targets} jsKey={publicEnv.kakaoJsKey} />
    </MapInspectionLayout>
  );
}
