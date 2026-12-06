import Link from "next/link";
import { getCurrentRound } from "@/lib/rounds/current";
import { getGeocodeCount } from "@/lib/geocode/service";
import { statusCounts } from "@/lib/targets/counts";
import { progressPercent } from "@/lib/targets/progress";
import { readChecklist } from "@/lib/checklist/load";
import { StatusCards } from "@/components/dashboard/status-cards";
import { ExportCard } from "@/components/export/export-card";
import { SetupFlow } from "@/components/home/setup-flow";
import { RoundMaterials } from "@/components/home/round-materials";

export const dynamic = "force-dynamic";

// 점검지가 없으면 회차 → 엑셀 → 지도 준비 화면, 있으면 현황과 이번 회차 자료를 보여 줍니다.

export default async function DashboardPage() {
  const round = await getCurrentRound().catch(() => null);
  const [counts, pending, failed, multiple] = round ? await Promise.all([
    statusCounts(round.id),
    getGeocodeCount(round.id, "pending"),
    getGeocodeCount(round.id, "failed"),
    getGeocodeCount(round.id, "multiple"),
  ]) : [null, 0, 0, 0] as const;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const issues = failed + multiple;

  if (!round || total === 0) {
    return <SetupFlow round={round} />;
  }

  const checklist = await readChecklist(round.id).catch(() => null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-4xl">대시보드</h1>
          <p className="mt-2 text-sm text-gray-500 md:text-base">
            선택한 회차: <b className="text-blue-600">{round.name}</b> · 점검지 {total.toLocaleString()}곳
          </p>
        </div>
        <Link href="/map" className="inline-flex min-h-10 items-center rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-ink-soft">
          지도에서 보기
        </Link>
      </div>

      {(pending > 0 || issues > 0) && (
        <div className="flex flex-wrap gap-2">
          {pending > 0 && (
            <Link href="/?upload=resume" className="rounded-full bg-blue-50 px-4 py-2 text-sm font-medium text-blue-900 hover:bg-blue-100">
              좌표 변환 대기 {pending.toLocaleString()}곳 · 이어서 변환하기
            </Link>
          )}
          {issues > 0 && (
            <Link href="/?upload=issues" className="rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100">
              주소 오류 {issues.toLocaleString()}건 · 확인하기
            </Link>
          )}
        </div>
      )}

      {counts && (
        <>
          <StatusCards counts={counts} percent={progressPercent(counts)} />
          <ExportCard key={round.id} counts={counts} />
        </>
      )}

      <RoundMaterials key={round.id} roundId={round.id} locked={round.locked} template={checklist?.template ?? null} />
    </div>
  );
}
