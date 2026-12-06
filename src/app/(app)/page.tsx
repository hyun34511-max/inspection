"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useApp } from "@/components/app-frame";
import { StatusCards } from "@/components/dashboard/status-cards";
import { ExportCard } from "@/components/export/export-card";
import { SetupFlow } from "@/components/home/setup-flow";
import { RoundMaterials } from "@/components/home/round-materials";
import { RouteLoading } from "@/components/route-loading";
import { dashboard } from "@/lib/local/store";
import { progressPercent } from "@/lib/targets/progress";
import type { TargetStatus } from "@/lib/targets/status";
import type { ChecklistTemplate } from "@/lib/checklist/hwpx";

type Dash = {
  roundId: string;
  counts: Record<TargetStatus, number>;
  pending: number;
  failed: number;
  multiple: number;
  template: ChecklistTemplate | null;
};

export default function DashboardPage() {
  const { current, revision } = useApp();
  const [data, setData] = useState<Dash | null>(null);

  useEffect(() => {
    let dead = false;
    if (!current) {
      setData(null);
      return;
    }
    dashboard(current.id).then((next) => { if (!dead) setData(next); }).catch(() => { if (!dead) setData(null); });
    return () => { dead = true; };
  }, [current, revision]);

  if (!current) return <SetupFlow round={null} />;
  if (!data || data.roundId !== current.id) return <RouteLoading />;

  const total = Object.values(data.counts).reduce((sum, count) => sum + count, 0);
  if (total === 0) return <SetupFlow round={current} />;
  const issues = data.failed + data.multiple;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-4xl">대시보드</h1>
          <p className="mt-2 text-sm text-gray-500 md:text-base">
            선택한 회차: <b className="text-blue-600">{current.name}</b> · 점검지 {total.toLocaleString()}곳
          </p>
        </div>
        <Link href="/map" className="inline-flex min-h-10 items-center rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-ink-soft">
          지도에서 보기
        </Link>
      </div>

      {(data.pending > 0 || issues > 0) && (
        <div className="flex flex-wrap gap-2">
          {data.pending > 0 && (
            <Link href="/?upload=resume" className="rounded-full bg-blue-50 px-4 py-2 text-sm font-medium text-blue-900 hover:bg-blue-100">
              좌표 변환 대기 {data.pending.toLocaleString()}곳 · 이어서 변환하기
            </Link>
          )}
          {issues > 0 && (
            <Link href="/?upload=issues" className="rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100">
              주소 오류 {issues.toLocaleString()}건 · 확인하기
            </Link>
          )}
        </div>
      )}

      <StatusCards counts={data.counts} percent={progressPercent(data.counts)} />
      <ExportCard key={`download-${current.id}`} roundId={current.id} counts={data.counts} />
      <RoundMaterials key={`materials-${current.id}`} roundId={current.id} locked={current.locked} template={data.template} />
    </div>
  );
}
