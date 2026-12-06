// 대기 중인 주소를 10곳씩 좌표로 바꿉니다. 카카오 호출만 서버가 하고, 결과는 이 브라우저에 기록합니다.
import {
  applyGeocode,
  geoCounts,
  getRound,
  getTarget,
  listTargets,
  notify,
  readCachedGeocode,
  setTargetAddress,
  type GeoCounts,
  type GeoJson,
} from "./store";

const PER_CALL = 10;

async function ask(items: { address: string; alt?: string | null }[]): Promise<{ error: string } | { results: GeoJson[] }> {
  const res = await fetch("/api/geocode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  }).catch(() => null);
  const body = res ? await res.json().catch(() => ({})) : {};
  if (!res || !res.ok) return { error: body.error ?? "좌표 변환에 실패했습니다. 통신 상태를 확인하고 다시 시도하세요." };
  if (!Array.isArray(body.results)) return { error: "좌표 변환 결과를 받지 못했습니다." };
  return { results: body.results as GeoJson[] };
}

export async function geocodeNext(roundId: string): Promise<{ processed: number; counts: GeoCounts; error?: string }> {
  const round = await getRound(roundId);
  if (!round) return { processed: 0, counts: { pending: 0, success: 0, multiple: 0, failed: 0, manual: 0, none: 0 }, error: "회차를 찾을 수 없습니다." };
  if (round.locked) return { processed: 0, counts: await geoCounts(roundId), error: "잠긴 회차입니다." };
  const pending = (await listTargets(roundId)).filter((target) => target.geocode_status === "pending").sort((a, b) => (a.row_no ?? 0) - (b.row_no ?? 0)).slice(0, PER_CALL);
  if (pending.length === 0) return { processed: 0, counts: await geoCounts(roundId) };

  const todo: typeof pending = [];
  let processed = 0;
  for (const target of pending) {
    const hit = await readCachedGeocode(target.address_raw ?? "");
    if (hit) {
      await applyGeocode(target.id, hit, { silent: true });
      processed += 1;
    } else todo.push(target);
  }
  if (todo.length > 0) {
    const remote = await ask(todo.map((target) => ({ address: target.address_raw ?? "", alt: target.address_alt })));
    if ("error" in remote) {
      notify();
      return { processed, counts: await geoCounts(roundId), error: remote.error };
    }
    for (let i = 0; i < todo.length; i++) {
      const result = remote.results[i];
      if (!result) {
        notify();
        return { processed, counts: await geoCounts(roundId), error: "좌표 변환 결과를 받지 못했습니다." };
      }
      await applyGeocode(todo[i].id, result, { silent: true });
      processed += 1;
    }
  }
  notify();
  return { processed, counts: await geoCounts(roundId) };
}

export async function fixAddress(id: string, address: string) {
  const fixed = address.trim();
  if (!fixed) return { error: "주소를 입력하세요." };
  if (fixed.length > 300) return { error: "주소가 너무 깁니다." };
  const saved = await setTargetAddress(id, fixed);
  if ("error" in saved) return saved;
  const hit = await readCachedGeocode(fixed);
  let result = hit;
  if (!result) {
    const remote = await ask([{ address: fixed }]);
    if ("error" in remote) return remote;
    result = remote.results[0];
    if (!result) return { error: "좌표 변환 결과를 받지 못했습니다." };
  }
  const status = await applyGeocode(id, result);
  const target = await getTarget(id);
  return {
    status,
    target: target ? {
      geocode_status: target.geocode_status,
      geocode_message: target.geocode_message,
      geocode_candidates: target.geocode_candidates,
      address_raw: target.address_raw,
    } : null,
  };
}
