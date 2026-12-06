export const dynamic = "force-dynamic";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isDbConfigured } from "@/lib/server-env";
import { Sidebar, MobileTabs, BrandMark } from "@/components/sidebar";
import { RoundSelect, type RoundItem } from "@/components/round-select";
import { UploadButton } from "@/components/upload/upload-button";
import { getRoundContext } from "@/lib/rounds/current";
import { getGeocodeCount } from "@/lib/geocode/service";
import { publicEnv } from "@/lib/env";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isDbConfigured()) redirect("/setup");
  return (
    <div className="flex min-h-screen">
      <Sidebar mapKey={publicEnv.kakaoJsKey} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-gray-200/70 bg-white px-4 py-3 md:px-8 md:py-4">
          <span className="flex items-center gap-1.5 font-extrabold tracking-tight text-ink md:hidden"><BrandMark size={30} />현장점검</span>
          <Suspense fallback={<p role="status" className="flex min-h-8 items-center text-sm text-gray-600">회차를 불러오는 중…</p>}>
            <RoundControls />
          </Suspense>
        </header>
        <main className="flex-1 p-4 pb-24 md:p-8 md:pb-8">{children}</main>
      </div>
      <MobileTabs mapKey={publicEnv.kakaoJsKey} />
    </div>
  );
}

async function RoundControls() {
  const context = await getRoundContext().then(
    ({ rounds, current }) => ({ rounds, current, error: null }),
    (error: unknown) => ({ rounds: [], current: null, error: error instanceof Error ? error.message : String(error) }),
  );
  const { rounds, current, error } = context;
  if (error !== null) {
    return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error} (Supabase 연결과 0001_init.sql 실행 여부를 확인하세요)</p>;
  }
  const items: RoundItem[] = rounds.map(({ id, name, targetCount, locked }) => ({ id, name, count: targetCount, locked }));
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <span className="hidden text-gray-500 sm:inline">점검 회차</span>
      <RoundSelect rounds={items} currentId={current?.id ?? null} autoManage={rounds.length === 0} />
      <Suspense fallback={<span aria-hidden="true" className="min-h-8 w-24 rounded-full bg-gray-100" />}>
        <RoundUpload current={current} />
      </Suspense>
    </div>
  );
}

async function RoundUpload({ current }: { current: Awaited<ReturnType<typeof getRoundContext>>["current"] }) {
  const pending = current ? await getGeocodeCount(current.id, "pending") : 0;
  return <UploadButton roundId={current?.id ?? null} roundName={current?.name ?? null} locked={current?.locked ?? false} pending={pending} />;
}
