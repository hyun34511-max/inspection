import Link from "next/link";
import { STATUS_META, STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";

// 현황 카드 5개. 카드를 누르면 점검지 지도가 그 상태로 걸러져 열립니다.
export function StatusCards({ counts, percent }: { counts: Record<TargetStatus, number>; percent: number }) {
  const total = counts.done + counts.incomplete + counts.on_hold;
  const card = "block rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:border-blue-300 focus-visible:outline-2 focus-visible:outline-blue-600";
  return (
    <section aria-label="점검 현황" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <Link href="/map" className={card} aria-label={`전체 점검지 ${total}곳, 지도에서 보기`}>
        <div className="text-sm font-medium text-gray-500">전체 점검지</div>
        <div className="mt-3 text-3xl font-extrabold tracking-tight text-ink">{total.toLocaleString()}<span className="ml-0.5 text-sm font-normal text-gray-500">곳</span></div>
      </Link>
      {STATUS_ORDER.map((s) => (
        <Link key={s} href={`/map?status=${s}`} className={card} aria-label={`${STATUS_META[s].label} ${counts[s]}곳, 지도에서 보기`}>
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full" style={{ background: `${STATUS_META[s].color}22` }}><span className="h-2 w-2 rounded-full" style={{ background: STATUS_META[s].color }} /></span>
            {s === "done" ? "점검 완료" : STATUS_META[s].label}
          </div>
          <div className="mt-3 text-3xl font-extrabold tracking-tight text-ink" style={{ color: counts[s] ? STATUS_META[s].color : undefined }}>
            {counts[s].toLocaleString()}<span className="ml-0.5 text-sm font-normal text-gray-500">곳</span>
          </div>
        </Link>
      ))}
      <div className="col-span-2 rounded-2xl bg-ink p-5 text-white shadow-card md:col-span-1">
        <div className="text-sm font-medium text-blue-200">진행률</div>
        <div className="mt-3 text-3xl font-extrabold tracking-tight">{percent}%</div>
        <div role="progressbar" aria-label="진행률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-blue-400" style={{ width: `${percent}%` }} />
        </div>
        <div className="mt-2 text-xs text-blue-200">완료 {counts.done.toLocaleString()} / 전체 {total.toLocaleString()}</div>
      </div>
    </section>
  );
}
