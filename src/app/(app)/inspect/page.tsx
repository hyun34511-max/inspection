import Link from "next/link";
import { getCurrentRound } from "@/lib/rounds/current";
import { InspectView } from "@/components/inspect/inspect-view";
import { listInspectionTargets } from "@/lib/results/inspection-targets";

export const dynamic = "force-dynamic";

export default async function InspectPage({ searchParams }: { searchParams: Promise<{ id?: string; from?: string }> }) {
  const [{ id, from }, round] = await Promise.all([searchParams, getCurrentRound().catch(() => null)]);
  if (!round) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검 결과 입력</h1>
        <p className="mt-2 text-sm text-gray-500">아직 점검 회차가 없습니다. <Link href="/" className="font-semibold text-blue-700 underline">점검 준비</Link>에서 회차를 만들어 주세요.</p>
      </div>
    );
  }
  const { targets, error, template } = await listInspectionTargets(round.id);
  if (error) return <p role="alert" className="text-sm text-red-700">점검지를 불러오지 못했습니다. ({error.message})</p>;
  return <InspectView key={round.id} roundId={round.id} roundName={round.name} locked={round.locked} targets={targets} template={template} initialId={id ?? null} backTo={from === "map" ? "/map" : null} />;
}
