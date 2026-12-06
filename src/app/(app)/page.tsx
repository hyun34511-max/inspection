import Link from "next/link";
import { getCurrentRound } from "@/lib/rounds/current";
import { getGeocodeCount } from "@/lib/geocode/service";
import { statusCounts } from "@/lib/targets/counts";
import { progressPercent } from "@/lib/targets/progress";
import { StatusCards } from "@/components/dashboard/status-cards";
import { ExportCard } from "@/components/export/export-card";

export const dynamic = "force-dynamic";

// 대시보드는 점검 현황만 보여 줍니다. 회차 관리는 상단 회차 목록의 + 버튼, 업로드는 상단 버튼에 있습니다.
// 상태는 완료·미완료·보류 3가지. 점검 전 대상지는 미완료로 집계합니다.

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-4xl">대시보드</h1>
        <p className="mt-2 text-sm text-gray-500 md:text-base">
          {round ? (
            <>선택한 회차: <b className="text-blue-600">{round.name}</b> · 대상지 {total.toLocaleString()}곳</>
          ) : (
            <>아직 점검 회차가 없습니다. 상단 회차 목록을 펼쳐 맨 아래 + 를 눌러 회차를 만드세요.</>
          )}
        </p>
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
          <ExportCard key={round!.id} counts={counts} />
        </>
      )}
    </div>
  );
}
