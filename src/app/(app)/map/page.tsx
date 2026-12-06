import Link from "next/link";
import { getCurrentRound } from "@/lib/rounds/current";
import { db } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";
import { TargetMap, type MapTarget } from "@/components/map/target-map";
import { MapInspectionLayout } from "@/components/map/map-inspection-layout";

export const dynamic = "force-dynamic";

// 점검지 지도: 현재 선택한 회차의 점검지만 불러옵니다 (회차 분리).
export default async function MapPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  // 대시보드 카드에서 오면 그 상태만 걸러 보여 줌
  const onlyStatus = STATUS_ORDER.includes(status as TargetStatus) ? (status as TargetStatus) : null;
  const round = await getCurrentRound().catch(() => null);
  if (!round) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검지 지도</h1>
        <p className="mt-2 text-sm text-gray-500">아직 점검 회차가 없습니다. <Link href="/" className="font-semibold text-blue-700 underline">점검 준비</Link>에서 회차를 만들어 주세요.</p>
      </div>
    );
  }
  const supa = db();
  const [{ data: rows, error }, { data: batches }] = await Promise.all([
    supa
      .from("round_targets")
      .select("id, batch_id, row_no, name, address_raw, lat, lng, status, geocode_status, raw_data")
      .eq("round_id", round.id)
      .order("row_no")
      .limit(5000),
    supa.from("upload_batches").select("id, headers").eq("round_id", round.id),
  ]);
  if (error) return <p role="alert" className="text-sm text-red-700">점검지를 불러오지 못했습니다. ({error.message})</p>;

  // 정보창에 원본 엑셀 열을 원래 순서대로 보여 주기 위해 업로드별 열 순서를 붙여 보냄
  const order = new Map((batches ?? []).map((b) => [b.id as string, (b.headers ?? []) as string[]]));
  const targets: MapTarget[] = (rows ?? []).map((r) => {
    const raw = (r.raw_data ?? {}) as Record<string, string>;
    const keys = order.get(r.batch_id as string) ?? Object.keys(raw);
    return {
      id: r.id,
      rowNo: r.row_no,
      name: r.name,
      address: r.address_raw,
      lat: r.lat,
      lng: r.lng,
      status: r.status,
      geocode: r.geocode_status,
      info: keys.filter((k) => raw[k] !== undefined && raw[k] !== "").map((k) => [k, String(raw[k])] as [string, string]),
    };
  });

  return (
    <MapInspectionLayout key={round.id} roundId={round.id} roundName={round.name}>
      <TargetMap key={onlyStatus ?? ""} initialStatus={onlyStatus} roundId={round.id} roundName={round.name} targets={targets} jsKey={publicEnv.kakaoJsKey} />
    </MapInspectionLayout>
  );
}
