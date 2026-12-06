"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadKakaoMaps, mapErrorText, type Kakao } from "@/lib/kakao/load-map";
import { STATUS_META, STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";
import { haversine, optimizeOpenPath } from "@/lib/route/optimize";
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export type MapTarget = {
  id: string;
  rowNo: number | null;
  name: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  status: TargetStatus;
  geocode: string;
  info: [string, string][]; // 원본 엑셀 열(원래 순서) → 값
};

type Pin = { overlay: Kakao; el: HTMLButtonElement };
// 방문 순서는 직선거리 기준 자체 알고리즘으로 브라우저에서 계산 (사용자 결정: 실제 도로 거리·시간은 추후 필요하면 추가)
type RouteResult = { startId: string; legs: { id: string; distance: number }[]; totalDistance: number; path: [number, number][]; manual?: boolean };
const START_COLOR = "#1d4ed8";
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`);

const hasLoc = (t: MapTarget) => t.lat !== null && t.lng !== null;
const inspectHref = (id: string) => `/inspect?id=${encodeURIComponent(id)}&from=map`;

// 출발지와 직접 바꾼 순서를 회차별로 기억 → 결과 입력 등 다른 화면에 다녀와도 경로가 유지됩니다 (이 브라우저 탭 안에서만)
type SavedRoute = { startId: string | null; order: string[] | null };
const memRoute = new Map<string, SavedRoute>();
function loadRoute(roundId: string): SavedRoute | null {
  try {
    const s = sessionStorage.getItem(`route:${roundId}`);
    if (s) return JSON.parse(s) as SavedRoute;
  } catch {
    // 저장소를 못 쓰는 환경이면 메모리 값 사용
  }
  return memRoute.get(roundId) ?? null;
}
function storeRoute(roundId: string, v: SavedRoute) {
  memRoute.set(roundId, v);
  try {
    sessionStorage.setItem(`route:${roundId}`, JSON.stringify(v));
  } catch {
    // 무시
  }
}

// 점검지 지도: 왼쪽 목록(검색·상태 필터·체크박스) + 오른쪽 카카오맵. 마커를 누르면 주소와 기본정보를 보여 줍니다.
// 필터와 '선택한 곳만 보기'는 브라우저 안에서만 걸러 그리므로 서버를 다시 부르지 않습니다.
export function TargetMap({ roundId, roundName, targets, jsKey, initialStatus = null }: { roundId: string; roundName: string; targets: MapTarget[]; jsKey: string; initialStatus?: TargetStatus | null }) {
  // 결과 입력을 열어도 현재 지도와 필터를 마운트한 채로 유지합니다.
  const openInspection = useCallback((href: string) => window.history.pushState(null, "", href), []);
  const [startId, setStartId] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeErr, setRouteErr] = useState<string | null>(null);
  const manualOrder = useRef<string[] | null>(null);
  const [restored, setRestored] = useState(false);
  // 기억해 둔 출발지·순서 복원 (출발지가 이 회차에 없으면 버림)
  useEffect(() => {
    const s = loadRoute(roundId);
    if (s?.startId && targets.some((t) => t.id === s.startId && hasLoc(t))) {
      manualOrder.current = s.order;
      setStartId(s.startId);
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundId]);
  const line = useRef<Kakao>(null);
  const [statuses, setStatuses] = useState<Set<TargetStatus>>(() => new Set(initialStatus ? [initialStatus] : STATUS_ORDER));
  const [q, setQ] = useState("");
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [onlyChecked, setOnlyChecked] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [mapErr, setMapErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // 지도에 찍을 수 있는 점검지(좌표 있음)가 하나도 없으면 모바일은 목록 탭으로 바로 엶
  const [mobileView, setMobileView] = useState<"map" | "list">(() => (targets.some(hasLoc) ? "map" : "list"));
  const mapEl = useRef<HTMLDivElement>(null);
  const k = useRef<{ kakao: Kakao; map: Kakao; clusterer: Kakao | null; pins: Map<string, Pin>; info: Kakao } | null>(null);
  const visiblePins = useRef(new Set<string>());
  const highlightedPin = useRef<string | null>(null);

  const byId = useMemo(() => new Map(targets.map((t) => [t.id, t])), [targets]);
  const counts = useMemo(() => {
    const c: Record<TargetStatus, number> = { done: 0, incomplete: 0, on_hold: 0 };
    for (const t of targets) c[t.status]++;
    return c;
  }, [targets]);
  // 주소 열 없이 올린 점검지(geocode "none")는 주소 오류로 세지 않음
  // 주소 열 없이 올린 회차(모든 점검지가 geocode "none")는 경로 안내 대신 주소가 필요하다는 문구
  const noAddressData = useMemo(() => targets.length > 0 && targets.every((t) => t.geocode === "none"), [targets]);
  const noLoc = useMemo(() => targets.filter((t) => !hasLoc(t) && t.geocode !== "none").length, [targets]);

  const listed = useMemo(() => {
    const s = q.trim().toLowerCase();
    return targets.filter((t) => statuses.has(t.status) && (!s || `${t.name ?? ""} ${t.address ?? ""}`.toLowerCase().includes(s)));
  }, [targets, statuses, q]);
  const selected = onlyChecked ? checked : null;
  const onMap = useMemo(() => listed.filter((t) => hasLoc(t) && (!selected || selected.has(t.id))), [listed, selected]);
  const onMapIds = useMemo(() => new Set(onMap.map((t) => t.id)), [onMap]);

  const fit = useCallback((list: MapTarget[]) => {
    const c = k.current;
    if (!c || list.length === 0) return;
    if (list.length === 1) {
      c.map.setLevel(4);
      c.map.setCenter(new c.kakao.maps.LatLng(list[0].lat, list[0].lng));
      return;
    }
    const b = new c.kakao.maps.LatLngBounds();
    for (const t of list) b.extend(new c.kakao.maps.LatLng(t.lat, t.lng));
    c.map.setBounds(b);
  }, []);

  // 지도 만들기 (회차가 바뀌면 컴포넌트가 새로 만들어짐)
  const hasTargets = targets.length > 0;
  useEffect(() => {
    let cancelled = false;
    if (!hasTargets) return;
    loadKakaoMaps(jsKey)
      .then((kakao) => {
        if (cancelled || !mapEl.current) return;
        const map = new kakao.maps.Map(mapEl.current, { center: new kakao.maps.LatLng(36.5, 127.8), level: 12 });
        map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
        const info = new kakao.maps.CustomOverlay({ yAnchor: 1, zIndex: 10, clickable: true });
        // 지도 바탕을 누르면 정보창 닫기 (clickable 오버레이 안을 누를 때는 이 이벤트가 생기지 않음)
        kakao.maps.event.addListener(map, "click", () => setOpenId(null));
        k.current = { kakao, map, clusterer: null, pins: new Map(), info };
        setReady(true);
      })
      .catch((e) => !cancelled && setMapErr(mapErrorText(e)));
    return () => {
      cancelled = true;
    };
  }, [hasTargets, jsKey]);

  // 마커 만들기. 주소 오류를 고치는 등 점검지 목록이 새로 오면 마커를 다시 만듦
  const [pinsVer, setPinsVer] = useState(0);
  useEffect(() => {
    const c = k.current;
    if (!ready || !c) return;
    c.clusterer?.clear();
    for (const p of c.pins.values()) p.overlay.setMap(null);
    visiblePins.current = new Set();
    // 점검지가 많으면 가까운 마커를 묶어 표시
    if (!c.clusterer && targets.length >= 100) c.clusterer = new c.kakao.maps.MarkerClusterer({ map: c.map, averageCenter: true, minLevel: 7 });
    const pins = new Map<string, Pin>();
    for (const t of targets) {
      if (!hasLoc(t)) continue;
      const m = STATUS_META[t.status];
      const el = document.createElement("button");
      el.type = "button";
      el.className = "pin flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-white px-1 text-xs font-bold text-white shadow-md";
      el.style.background = m.color;
      el.textContent = m.short;
      el.setAttribute("aria-label", `${t.name ?? "이름 없음"} (${m.label})`);
      el.addEventListener("click", () => setOpenId(t.id));
      const overlay = new c.kakao.maps.CustomOverlay({ position: new c.kakao.maps.LatLng(t.lat, t.lng), content: el, yAnchor: 0.5, clickable: true });
      pins.set(t.id, { overlay, el });
    }
    c.pins = pins;
    setPinsVer((v) => v + 1);
  }, [ready, targets]);

  // 필터에 맞는 마커만 표시
  useEffect(() => {
    const c = k.current;
    if (!ready || !c || pinsVer === 0) return;
    const previous = visiblePins.current;
    const added = [...onMapIds].filter((id) => !previous.has(id));
    const removed = [...previous].filter((id) => !onMapIds.has(id));
    if (c.clusterer) {
      if (removed.length) c.clusterer.removeMarkers(removed.map((id) => c.pins.get(id)?.overlay).filter(Boolean), true);
      if (added.length) c.clusterer.addMarkers(added.map((id) => c.pins.get(id)?.overlay).filter(Boolean), true);
      if (added.length || removed.length) c.clusterer.redraw();
    } else {
      for (const id of removed) c.pins.get(id)?.overlay.setMap(null);
      for (const id of added) c.pins.get(id)?.overlay.setMap(c.map);
    }
    visiblePins.current = onMapIds;
  }, [ready, onMapIds, pinsVer]);

  useEffect(() => {
    if (openId && !onMapIds.has(openId)) setOpenId(null);
  }, [onMapIds, openId]);

  // 처음 열 때, '선택한 곳만 보기'를 켤 때 보이는 점검지에 맞춰 지도 범위 조정
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || pinsVer === 0) return;
    if (!fitted.current || onlyChecked) fit(onMap);
    fitted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinsVer > 0, onlyChecked]);

  // 정보창
  useEffect(() => {
    const c = k.current;
    if (!ready || !c) return;
    for (const id of [highlightedPin.current, openId]) {
      const el = id ? c.pins.get(id)?.el : null;
      if (!el) continue;
      el.classList.toggle("ring-4", id === openId);
      el.classList.toggle("ring-blue-400", id === openId);
      el.style.zIndex = id === openId ? "5" : "";
    }
    highlightedPin.current = openId;
    const t = openId ? byId.get(openId) : null;
    if (!t || !hasLoc(t)) {
      c.info.setMap(null);
      return;
    }
    c.info.setContent(infoBox(t, () => setOpenId(null), t.id === startId, () => { manualOrder.current = null; setStartId(t.id); setOpenId(null); }, openInspection));
    c.info.setPosition(new c.kakao.maps.LatLng(t.lat, t.lng));
    c.info.setMap(c.map);
    c.map.panTo(new c.kakao.maps.LatLng(t.lat, t.lng));
  }, [ready, openId, byId, pinsVer, startId, openInspection]);

  // 출발지·방문 순서를 마커 글자로 표시 (출발 / 1, 2, 3 …)
  useEffect(() => {
    const c = k.current;
    if (!ready || !c) return;
    const seq = new Map(route?.legs.map((l, i) => [l.id, i + 1]) ?? []);
    for (const [id, p] of c.pins) {
      const t = byId.get(id)!;
      const m = STATUS_META[t.status];
      const isStart = id === startId;
      p.el.textContent = isStart ? "출발" : seq.has(id) ? String(seq.get(id)) : m.short;
      p.el.style.background = isStart ? START_COLOR : m.color;
      p.el.setAttribute("aria-label", `${t.name ?? "이름 없음"} (${isStart ? "출발지" : seq.has(id) ? `${seq.get(id)}번째 방문, ${m.label}` : m.label})`);
    }
    line.current?.setMap(null);
    line.current = null;
    if (route && route.path.length > 1) {
      line.current = new c.kakao.maps.Polyline({
        path: route.path.map(([lat, lng]) => new c.kakao.maps.LatLng(lat, lng)),
        strokeWeight: 5,
        strokeColor: START_COLOR,
        strokeOpacity: 0.75,
      });
      line.current.setMap(c.map);
    }
  }, [ready, pinsVer, startId, route, byId]);

  // 경로 계산 대상: 지금 지도에 표시된 점검지 (+ 출발지)
  const routeIds = useMemo(() => {
    const ids = onMap.map((t) => t.id).filter((id) => id !== startId);
    return startId ? [startId, ...ids] : ids;
  }, [onMap, startId]);

  // 경로가 있으면 목록을 방문 순서대로 (출발지 → 1 → 2 …, 경로에 없는 점검지는 뒤에)
  const seqOf = useMemo(() => {
    const m = new Map<string, { n: number; distance: number | null }>();
    if (!route) return m;
    m.set(route.startId, { n: 0, distance: null });
    route.legs.forEach((l, i) => m.set(l.id, { n: i + 1, distance: l.distance }));
    return m;
  }, [route]);
  const shown = useMemo(() => {
    if (!route) return listed;
    const inRoute = listed.filter((t) => seqOf.has(t.id)).sort((a, b) => seqOf.get(a.id)!.n - seqOf.get(b.id)!.n);
    return [...inRoute, ...listed.filter((t) => !seqOf.has(t.id))];
  }, [listed, route, seqOf]);

  // 목록을 길게 눌러 끌어서 방문 순서를 직접 바꿈 (출발지는 맨 앞 고정)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function onDragEnd(e: DragEndEvent) {
    if (!route || !e.over || e.active.id === e.over.id) return;
    const ids = route.legs.map((l) => l.id);
    const moved = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    const ordered = [route.startId, ...moved].map((id) => byId.get(id)!) as (MapTarget & { lat: number; lng: number })[];
    const legs = moved.map((id, i) => ({ id, distance: haversine(ordered[i], ordered[i + 1]) }));
    manualOrder.current = moved;
    setRoute({ startId: route.startId, legs, totalDistance: legs.reduce((a, l) => a + l.distance, 0), path: ordered.map((p) => [p.lat, p.lng]), manual: true });
  }

  // 출발지를 정하면 바로 방문 순서를 계산해 경로를 그림. 필터·선택을 바꾸면 다시 계산
  const lastStart = useRef<string | null>(null);
  useEffect(() => {
    if (!restored) return;
    if (!startId) {
      setRoute(null);
      setRouteErr(null);
      lastStart.current = null;
      return;
    }
    const pts = routeIds.map((id) => byId.get(id)).filter((t): t is MapTarget & { lat: number; lng: number } => !!t && hasLoc(t));
    if (pts.length < 2) {
      setRoute(null);
      setRouteErr("출발지 말고 지도에 표시된 점검지가 1곳 이상 있어야 합니다.");
      return;
    }
    setRouteErr(null);
    // 직접 바꾼 순서가 있고 점검지 구성이 그대로면 그 순서를 유지
    const mo = manualOrder.current;
    const rest = pts.slice(1).map((p) => p.id);
    if (mo && mo.length === rest.length && rest.every((id) => mo.includes(id))) {
      const ordered = [pts[0], ...mo.map((id) => byId.get(id)!)] as (MapTarget & { lat: number; lng: number })[];
      const legs = mo.map((id, i) => ({ id, distance: haversine(ordered[i], ordered[i + 1]) }));
      setRoute({ startId, legs, totalDistance: legs.reduce((s, l) => s + l.distance, 0), path: ordered.map((p) => [p.lat, p.lng]), manual: true });
      if (lastStart.current !== startId) fit(ordered);
      lastStart.current = startId;
      return;
    }
    manualOrder.current = null;
    const cost = pts.map((a) => pts.map((b) => haversine(a, b)));
    const order = optimizeOpenPath(cost);
    const legs = order.slice(1).map((j, i) => ({ id: pts[j].id, distance: cost[order[i]][j] }));
    const ordered = order.map((i) => pts[i]);
    setRoute({ startId, legs, totalDistance: legs.reduce((s, l) => s + l.distance, 0), path: ordered.map((p) => [p.lat, p.lng]) });
    if (lastStart.current !== startId) fit(ordered); // 출발지를 새로 정했을 때만 지도 범위 맞춤
    lastStart.current = startId;
  }, [restored, startId, routeIds, byId, fit]);

  // 경로(출발지·직접 바꾼 순서) 기억
  useEffect(() => {
    if (restored) storeRoute(roundId, { startId, order: route?.manual ? route.legs.map((l) => l.id) : null });
  }, [restored, roundId, startId, route]);

  // 모바일에서 지도 탭으로 돌아오면 지도 크기 다시 계산
  useEffect(() => {
    if (mobileView === "map") k.current?.map.relayout();
  }, [mobileView]);

  function toggleStatus(s: TargetStatus) {
    const next = new Set(statuses);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setStatuses(next);
  }
  function toggleCheck(id: string) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  }
  function openFromList(t: MapTarget) {
    // 지도 위치가 없는 점검지는 바로 결과 입력 화면으로
    if (!hasLoc(t)) return openInspection(inspectHref(t.id));
    if (openId === t.id) {
      setOpenId(null);
      return;
    }
    setOpenId(t.id);
    setMobileView("map");
  }

  if (targets.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검지 지도</h1>
        <p className="mt-2 text-sm text-gray-500">
          <b className="text-blue-600">{roundName}</b> 회차에 등록된 점검지가 없습니다. <Link href="/" className="font-semibold text-blue-700 underline">점검 준비</Link>에서 엑셀을 올려 주세요.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">점검지 지도</h1>
          <p className="mt-1 text-sm text-gray-500">
            <b className="text-blue-600">{roundName}</b> · 전체 {targets.length.toLocaleString()}곳 중 지도에 <b className="text-gray-800">{onMap.length.toLocaleString()}곳</b> 표시
          </p>
        </div>
        {noLoc > 0 && (
          <Link href="/map?upload=issues" className="rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100">
            위치를 모르는 점검지 {noLoc.toLocaleString()}곳 · 주소 오류 확인
          </Link>
        )}
      </div>

      <div className="flex rounded-full bg-gray-200/70 p-1 text-sm md:hidden" role="tablist" aria-label="보기 전환">
        {(["map", "list"] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={mobileView === v} onClick={() => setMobileView(v)}
            className={`flex-1 rounded-full py-2 font-bold tracking-tight ${mobileView === v ? "bg-white text-ink shadow-card ring-1 ring-gray-300" : "text-gray-500"}`}>
            {v === "map" ? "지도" : `목록 (${listed.length})`}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:h-[calc(100vh-13.5rem)] md:min-h-[28rem] md:grid-cols-[20rem_1fr]">
        <aside aria-label="점검지 목록" className={`${mobileView === "list" ? "flex" : "hidden"} min-h-0 flex-col rounded-2xl border border-gray-200/70 bg-white shadow-card md:flex`}>
          <section aria-label="방문 경로" className="max-h-[45%] shrink-0 space-y-2 overflow-y-auto border-b border-gray-100 bg-blue-50/40 p-3 text-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold tracking-tight text-ink">방문 경로</h2>
              {(startId || route) && (
                <button type="button" onClick={() => { manualOrder.current = null; setStartId(null); }} className="text-xs text-gray-500 hover:underline">출발지 해제</button>
              )}
            </div>
            {noAddressData ? (
              <p className="text-xs text-amber-800">방문 경로를 쓰려면 주소 데이터가 필요합니다. 엑셀을 다시 올릴 때 ‘주소 열’을 골라 주세요.</p>
            ) : (<>
            <p className="text-xs text-gray-700">
              출발지:{" "}
              {startId ? <b className="text-blue-800">{byId.get(startId)?.name || "(이름 없음)"}</b> : <span className="text-gray-500">지도에서 마커를 누르고 ‘출발지로 지정’을 고르세요.</span>}
            </p>
            {!startId && <p className="text-[11px] text-gray-500">출발지를 정하면 지금 지도에 표시된 점검지를 직선거리 합이 가장 짧은 순서로 바로 추천합니다. 필터나 선택을 바꾸면 다시 계산합니다.</p>}
            </>)}
            {routeErr && <p role="alert" className="text-xs text-red-700">{routeErr}</p>}
            {route && (
              <div className="space-y-1.5">
                <p className="text-sm">
                  {route.path.length}곳 방문 (출발지 포함) · 총 직선거리 <b>{km(route.totalDistance)}</b>
                </p>
                <p className="text-[11px] text-gray-700">
                  아래 목록이 방문 순서대로 정렬됩니다. 항목을 <b>길게 눌러 위아래로 끌면</b> 순서를 직접 바꿀 수 있습니다.
                  {route.manual && <span className="text-blue-800"> (직접 바꾼 순서)</span>}
                </p>
                <p className="text-[11px] text-gray-500">직선거리 기준이라 실제 도로 이동 거리와 다를 수 있습니다. 마지막 방문지는 계산 결과로 자동 지정됩니다.</p>
              </div>
            )}
          </section>
          <div className="space-y-2 border-b border-gray-100 p-3">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="점검지명·주소 검색" aria-label="점검지 검색"
              className="w-full rounded-full border border-transparent bg-gray-100 px-4 py-2 text-base outline-none focus:border-blue-400 focus:bg-white md:text-sm" />
            <div className="flex flex-wrap gap-1.5" aria-label="상태 필터">
              {STATUS_ORDER.map((s) => {
                const on = statuses.has(s);
                return (
                  <button key={s} type="button" aria-pressed={on} onClick={() => toggleStatus(s)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? "border-gray-400 bg-white font-semibold text-gray-900" : "border-gray-200 bg-gray-50 text-gray-400 line-through"}`}>
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_META[s].color, opacity: on ? 1 : 0.35 }} />
                    {STATUS_META[s].label} {counts[s].toLocaleString()}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={onlyChecked} onChange={(e) => setOnlyChecked(e.target.checked)} />
                선택한 곳만 지도에 표시
              </label>
              <span className="flex items-center gap-2 text-gray-500">
                선택 {checked.size}
                <button type="button" className="text-blue-700 hover:underline" onClick={() => setChecked(new Set([...checked, ...listed.map((t) => t.id)]))}>모두 선택</button>
                <button type="button" className="text-blue-700 hover:underline disabled:text-gray-300" disabled={checked.size === 0} onClick={() => setChecked(new Set())}>해제</button>
              </span>
            </div>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <ul aria-label={route ? "방문 순서대로 정렬된 점검지" : undefined} className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto max-md:max-h-[60vh]">
              <SortableContext items={route ? route.legs.map((l) => l.id) : []} strategy={verticalListSortingStrategy}>
                {shown.map((t) => {
                  const sq = seqOf.get(t.id);
                  const row = (
                    <TargetRow t={t} sq={sq} showSeq={!!route} open={openId === t.id} checked={checked.has(t.id)}
                      onCheck={() => toggleCheck(t.id)} onOpen={() => openFromList(t)} />
                  );
                  return sq && sq.n > 0 ? <SortableItem key={t.id} id={t.id} open={openId === t.id}>{row}</SortableItem> : (
                    <li key={t.id} className={`flex items-start gap-2 px-3 py-2 ${openId === t.id ? "bg-blue-50" : ""}`}>{row}</li>
                  );
                })}
              </SortableContext>
              {listed.length === 0 && <li className="px-3 py-6 text-center text-sm text-gray-500">조건에 맞는 점검지가 없습니다.</li>}
            </ul>
          </DndContext>
        </aside>

        <div className={`${mobileView === "map" ? "block" : "hidden"} relative h-[65vh] min-h-0 overflow-hidden rounded-2xl border border-gray-200/70 bg-gray-100 shadow-card md:block md:h-full`}>
          <div ref={mapEl} className="h-full w-full" aria-label="점검지 지도" />
          {mapErr && (
            <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-gray-700">
              <p className="max-w-md rounded-2xl bg-white p-4 shadow">{mapErr}</p>
            </div>
          )}
          {!mapErr && !ready && <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">지도를 불러오는 중…</p>}
          {ready && (
            <>
              <button type="button" onClick={() => fit(onMap)} className="absolute left-2 top-2 z-10 rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs shadow hover:bg-gray-50">
                표시된 곳 전체 보기
              </button>
              <ul aria-label="마커 색 안내" className="absolute bottom-2 left-2 z-10 flex gap-2 rounded-xl bg-white/90 px-2 py-1 text-[11px] shadow">
                {STATUS_ORDER.map((s) => (
                  <li key={s} className="flex items-center gap-1">
                    <span aria-hidden="true" className="flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: STATUS_META[s].color }}>{STATUS_META[s].short}</span>
                    {STATUS_META[s].label}
                  </li>
                ))}
              </ul>
              {onlyChecked && checked.size === 0 && (
                <p className="absolute inset-x-0 top-12 z-10 mx-auto w-fit rounded-xl bg-white px-3 py-1.5 text-xs text-gray-700 shadow">목록에서 체크한 점검지가 없습니다.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// 마커 위 정보창. 엑셀 값은 textContent 로만 넣어 스크립트가 끼어들지 못하게 합니다.
function infoBox(t: MapTarget, onClose: () => void, isStart: boolean, onStart: () => void, onInspect: (href: string) => void): HTMLElement {
  const m = STATUS_META[t.status];
  const box = document.createElement("div");
  box.className = "mb-5 w-72 max-w-[80vw] rounded-2xl border border-gray-200/70 bg-white shadow-card text-left text-sm shadow-lg";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", `${t.name ?? "점검지"} 정보`);
  const head = document.createElement("div");
  head.className = "flex items-start justify-between gap-2 border-b border-gray-100 px-3 py-2";
  const title = document.createElement("div");
  title.className = "min-w-0";
  const name = document.createElement("div");
  name.className = "font-semibold break-words";
  name.textContent = t.name || "(이름 없음)";
  const badge = document.createElement("span");
  badge.className = "mt-0.5 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold text-white";
  badge.style.background = m.color;
  badge.textContent = m.label;
  title.append(name, badge);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "shrink-0 rounded px-1.5 text-gray-500 hover:bg-gray-100";
  close.setAttribute("aria-label", "정보창 닫기");
  close.textContent = "✕";
  close.addEventListener("click", onClose);
  head.append(title, close);
  const body = document.createElement("div");
  body.className = "max-h-56 space-y-1.5 overflow-y-auto px-3 py-2";
  const addr = document.createElement("p");
  addr.className = "text-gray-800";
  addr.textContent = t.address || "주소 없음";
  body.append(addr);
  if (t.info.length) {
    const dl = document.createElement("dl");
    dl.className = "grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs";
    for (const [key, val] of t.info) {
      const dt = document.createElement("dt");
      dt.className = "text-gray-500";
      dt.textContent = key;
      const dd = document.createElement("dd");
      dd.className = "break-words text-gray-800";
      dd.textContent = val;
      dl.append(dt, dd);
    }
    body.append(dl);
  }
  if (t.rowNo) {
    const row = document.createElement("p");
    row.className = "text-[11px] text-gray-400";
    row.textContent = `엑셀 ${t.rowNo}행`;
    body.append(row);
  }
  const foot = document.createElement("div");
  foot.className = "border-t border-gray-100 px-3 py-2";
  const start = document.createElement("button");
  start.type = "button";
  start.disabled = isStart;
  start.className = "w-full rounded-full bg-ink px-2 py-1.5 text-xs font-semibold text-white hover:bg-ink-soft disabled:bg-blue-100 disabled:text-blue-900";
  start.textContent = isStart ? "출발지로 지정됨" : "출발지로 지정";
  start.addEventListener("click", onStart);
  const go = document.createElement("a");
  const href = inspectHref(t.id);
  go.href = href;
  go.className = "mt-1.5 block w-full rounded-full border border-ink px-2 py-1.5 text-center text-xs font-semibold text-ink hover:bg-blue-50";
  go.textContent = "결과 입력";
  go.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onInspect(href);
  });
  foot.append(start, go);
  box.append(head, body, foot);
  // 정보창 안을 눌러도 지도가 끌리지 않게
  box.addEventListener("mousedown", (e) => e.stopPropagation());
  box.addEventListener("touchstart", (e) => e.stopPropagation());
  return box;
}

type Seq = { n: number; distance: number | null } | undefined;

function TargetRow({ t, sq, showSeq, open, checked, onCheck, onOpen }: { t: MapTarget; sq: Seq; showSeq: boolean; open: boolean; checked: boolean; onCheck: () => void; onOpen: () => void }) {
  const m = STATUS_META[t.status];
  const loc = hasLoc(t);
  return (
    <>
      {showSeq && (
        <span className={`mt-0.5 w-8 shrink-0 text-center text-xs font-bold ${sq ? "text-blue-800" : "text-gray-300"}`} aria-label={sq ? (sq.n === 0 ? "출발지" : `${sq.n}번째 방문`) : "경로에 없음"}>
          {sq ? (sq.n === 0 ? "출발" : sq.n) : "–"}
        </span>
      )}
      <input type="checkbox" className="mt-1" checked={checked} onChange={onCheck} aria-label={`${t.name ?? "이름 없음"} 선택`} />
      <button type="button" aria-pressed={open} onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1.5">
          <span className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ background: m.color }}>{m.label}</span>
          <span className="truncate text-sm font-medium">{t.name || "(이름 없음)"}</span>
        </span>
        {(t.address || t.geocode !== "none") && <span className="mt-0.5 block truncate text-xs text-gray-500">{t.address || "주소 없음"}</span>}
        {sq && sq.distance !== null && <span className="mt-0.5 block text-xs text-blue-800">앞 지점에서 직선 {km(sq.distance)}</span>}
        {!loc && (t.geocode === "none"
          ? <span className="mt-0.5 block text-xs text-gray-500">지도 위치 없음 · 누르면 결과 입력</span>
          : <span className="mt-0.5 block text-xs text-amber-700">위치 모름 · 누르면 결과 입력</span>)}
      </button>
    </>
  );
}

// 길게 눌러 끌 수 있는 목록 항목 (방문 순서가 있는 점검지만)
function SortableItem({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} {...attributes} {...listeners} aria-roledescription="순서를 바꿀 수 있는 항목"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`relative flex touch-manipulation select-none items-start gap-2 px-3 py-2 ${open ? "bg-blue-50" : "bg-white"} ${isDragging ? "z-10 shadow-lg ring-2 ring-blue-400" : ""}`}>
      {children}
      <span aria-hidden="true" className="mt-1 shrink-0 cursor-grab text-gray-400" title="길게 눌러 끌기">≡</span>
    </li>
  );
}
