// 방문 순서 계산 (무료, 서버에서 직접 계산). 출발지(0번)는 고정, 마지막 방문지는 계산 결과로 정해집니다.
// cost[i][j] = i → j 이동 비용(초). 최근접 이웃으로 첫 순서를 만들고 2-opt 로 다듬습니다.
export function optimizeOpenPath(cost: number[][]): number[] {
  const n = cost.length;
  if (n <= 2) return [...Array(n).keys()];
  const left = new Set([...Array(n).keys()].slice(1));
  const order = [0];
  while (left.size) {
    const last = order[order.length - 1];
    let best = -1;
    for (const j of left) if (best < 0 || cost[last][j] < cost[last][best]) best = j;
    order.push(best);
    left.delete(best);
  }
  const total = (o: number[]) => o.slice(1).reduce((s, v, i) => s + cost[o[i]][v], 0);
  let improved = true;
  let cur = total(order);
  for (let round = 0; improved && round < 50; round++) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        // i..k 구간을 뒤집어 봄 (도로는 방향에 따라 시간이 달라서 전체 비용을 다시 계산)
        const cand = [...order.slice(0, i), ...order.slice(i, k + 1).reverse(), ...order.slice(k + 1)];
        const c = total(cand);
        if (c < cur - 1e-9) {
          order.splice(0, n, ...cand);
          cur = c;
          improved = true;
        }
      }
    }
  }
  return order;
}

// 두 좌표 사이 직선거리(m)
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
