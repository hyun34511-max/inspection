"use client";
import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "./nav";
import { loadKakaoMaps } from "@/lib/kakao/load-map";

function warmMap(key: string) {
  if (key) void loadKakaoMaps(key).catch(() => {});
}

function NavigationProgress() {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" className="ml-2 text-xs font-normal">여는 중…</span> : null;
}

export function Sidebar({ mapKey, prepared }: { mapKey: string; prepared: boolean }) {
  const path = usePathname();
  const items = prepared ? NAV_ITEMS : NAV_ITEMS.filter((item) => item.href !== "/map");
  return (
    <nav aria-label="주 메뉴" className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-gray-200/70 bg-white md:flex">
      <Link href="/" className="flex items-center gap-2.5 px-5 py-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
        <BrandMark />
        <span className="text-[17px] font-extrabold tracking-tight text-ink">현장점검 <span className="text-blue-600">통합관리</span></span>
      </Link>
      <ul className="flex-1 space-y-1 px-3">
        {items.map((item) => (
          <li key={item.href}>
            <Link href={item.href} aria-current={path === item.href ? "page" : undefined}
              onPointerEnter={item.href === "/map" && path !== "/map" ? () => warmMap(mapKey) : undefined}
              onFocus={item.href === "/map" && path !== "/map" ? () => warmMap(mapKey) : undefined}
              className={`block rounded-full px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                path === item.href ? "bg-ink text-white" : "text-gray-600 hover:bg-gray-100 hover:text-ink"
              }`}>
              {item.label}
              <NavigationProgress />
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-5 pb-5 text-xs leading-snug text-gray-500">데이터는 외부 서버에 저장됩니다.</p>
    </nav>
  );
}

// 모바일 하단 탭: 대시보드·점검지 지도만 (결과 입력은 지도 정보창에서 엶)
// 누르면 남색 선택 표시가 옆 탭으로 스르륵 미끄러져 갑니다 (하단 탭에만 적용)
export function MobileTabs({ mapKey, prepared }: { mapKey: string; prepared: boolean }) {
  const path = usePathname();
  const routeIdx = NAV_ITEMS.findIndex((t) => t.href === path);
  // 누른 즉시 움직이도록, 화면이 바뀌기 전까지는 누른 탭을 기억
  const [tapped, setTapped] = useState<{ idx: number; from: string } | null>(null);
  const idx = tapped && tapped.from === path ? tapped.idx : routeIdx;
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-gray-200/70 bg-white/95 backdrop-blur md:hidden">
      <p className="px-3 pt-1.5 text-center text-[11px] leading-snug text-gray-500">데이터는 외부 서버에 저장됩니다.</p>
      {prepared && (
        <nav aria-label="하단 메뉴" className="px-3 py-2">
          <div className="relative flex">
            <span aria-hidden="true" data-tab-indicator=""
              className={`absolute inset-y-0 left-0 rounded-full bg-ink transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none ${idx < 0 ? "opacity-0" : ""}`}
              style={{ width: `${100 / NAV_ITEMS.length}%`, transform: `translateX(${Math.max(idx, 0) * 100}%)` }} />
            {NAV_ITEMS.map((item, i) => (
              <Link key={item.href} href={item.href} aria-current={i === routeIdx ? "page" : undefined}
                onPointerDown={item.href === "/map" && path !== "/map" ? () => warmMap(mapKey) : undefined}
                onClick={() => setTapped({ idx: i, from: path })}
                className={`relative z-[1] flex-1 rounded-full py-2.5 text-center text-sm font-semibold transition-colors duration-300 ${i === idx ? "text-white" : "text-gray-600"}`}>
                {item.label}
                <NavigationProgress />
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

// 로고 표시: 점검 캐릭터 (public/mascot.png)
export function BrandMark({ size = 40 }: { size?: number }) {
  return <Image src="/mascot.png" alt="" aria-hidden="true" width={size} height={size} unoptimized priority className="shrink-0" />;
}
