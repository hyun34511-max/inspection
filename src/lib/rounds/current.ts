import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase/server";

export const ROUND_COOKIE = "round_id";

export type Round = {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: "active" | "closed";
  locked: boolean;
  created_at: string;
};

type RoundSummary = Round & { targetCount: number };

async function listRounds(): Promise<RoundSummary[]> {
  const { data, error } = await db()
    .from("rounds")
    .select("id, name, start_date, end_date, status, locked, created_at, round_targets(count)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`회차 목록 조회 실패: ${error.message}`);
  return (data ?? []).map(({ round_targets, ...round }) => ({
    ...round,
    targetCount: (round_targets as unknown as { count: number }[])[0]?.count ?? 0,
  }));
}

// 한 번의 페이지 요청 안에서만 공통 메뉴와 본문의 조회를 공유합니다.
export const getRoundContext = cache(async () => {
  const [rounds, store] = await Promise.all([listRounds(), cookies()]);
  const id = store.get(ROUND_COOKIE)?.value;
  return { rounds, current: rounds.find((r) => r.id === id) ?? rounds[0] ?? null };
});

export async function getCurrentRound(): Promise<Round | null> {
  return (await getRoundContext()).current;
}
