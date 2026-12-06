import { getCurrentRound } from "@/lib/rounds/current";
import { listInspectionTargets } from "@/lib/results/inspection-targets";

export async function GET() {
  const round = await getCurrentRound().catch(() => null);
  if (!round) return Response.json(null, { status: 404 });
  const { targets, error, template } = await listInspectionTargets(round.id);
  if (error) return Response.json(null, { status: 500 });
  return Response.json({ roundId: round.id, locked: round.locked, targets, template }, { headers: { "Cache-Control": "private, no-store" } });
}
