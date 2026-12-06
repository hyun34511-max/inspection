import { db } from "@/lib/supabase/server";
import { STATUS_ORDER, type TargetStatus } from "./status";

// 회차의 상태별 대상지 수를 DB에서 집계 (회차 분리: round_id 필수)
export async function statusCounts(roundId: string): Promise<Record<TargetStatus, number>> {
  const supa = db();
  const entries = await Promise.all(
    STATUS_ORDER.map(async (s) => {
      const { count, error } = await supa.from("round_targets").select("id", { count: "exact", head: true }).eq("round_id", roundId).eq("status", s);
      if (error) throw new Error(error.message);
      return [s, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<TargetStatus, number>;
}
