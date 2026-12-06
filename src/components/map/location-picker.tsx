"use client";
import { useEffect, useRef, useState } from "react";
import { loadKakaoMaps, mapErrorText, type Kakao } from "@/lib/kakao/load-map";
import { publicEnv } from "@/lib/env";

// 주소 오류 건: 지도를 눌러 위치를 찍고 저장합니다.
export function LocationPicker({ targetId, center, onSaved, onCancel }: {
  targetId: string;
  center: { lat: number; lng: number } | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const marker = useRef<Kakao>(null);

  useEffect(() => {
    let cancelled = false;
    loadKakaoMaps(publicEnv.kakaoJsKey)
      .then((kakao) => {
        if (cancelled || !el.current) return;
        const c = center ?? { lat: 36.5, lng: 127.8 };
        const map = new kakao.maps.Map(el.current, { center: new kakao.maps.LatLng(c.lat, c.lng), level: center ? 6 : 12 });
        map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
        marker.current = new kakao.maps.Marker();
        kakao.maps.event.addListener(map, "click", (e: Kakao) => {
          const ll = e.latLng;
          marker.current.setPosition(ll);
          marker.current.setMap(map);
          setPos({ lat: ll.getLat(), lng: ll.getLng() });
        });
      })
      .catch((e) => !cancelled && setErr(mapErrorText(e)));
    return () => {
      cancelled = true;
    };
  }, [center]);

  async function save() {
    if (!pos) return;
    setBusy(true);
    setErr(null);
    const res = await fetch(`/api/targets/${targetId}/location`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pos) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(body.error ?? `오류 (${res.status})`);
    onSaved();
  }

  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-gray-600">지도에서 대상지 위치를 누른 뒤 저장하세요.</p>
      <div className="relative h-64 overflow-hidden rounded-xl border border-gray-200 bg-gray-100">
        <div ref={el} className="h-full w-full" aria-label="위치 지정 지도" />
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={!pos || busy}
          className="rounded-full bg-ink px-3 py-1.5 text-sm font-semibold text-white hover:bg-ink-soft disabled:opacity-50">
          {busy ? "저장 중…" : "이 위치로 저장"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-full border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">취소</button>
      </div>
    </div>
  );
}
