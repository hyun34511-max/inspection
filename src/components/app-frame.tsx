"use client";

import { createContext, Suspense, useContext, useEffect, useState } from "react";
import { Sidebar, MobileTabs, BrandMark } from "@/components/sidebar";
import { RoundSelect, type RoundItem } from "@/components/round-select";
import { UploadHost, UploadQuery } from "@/components/upload/upload-button";
import { RouteLoading } from "@/components/route-loading";
import { loadShell, subscribe, type Shell } from "@/lib/local/store";
import { publicEnv } from "@/lib/env";

type AppState = Shell & { revision: number };

const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("앱 저장 공간이 아직 준비되지 않았습니다.");
  return value;
}

export function AppFrame({ children }: { children: React.ReactNode }) {
  const [snap, setSnap] = useState<Shell | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    const load = () => {
      loadShell()
        .then((next) => { if (!dead) setSnap(next); })
        .catch((reason: unknown) => { if (!dead) setError(reason instanceof Error ? reason.message : String(reason)); });
    };
    load();
    const stop = subscribe(() => {
      setRevision((n) => n + 1);
      load();
    });
    return () => { dead = true; stop(); };
  }, []);

  if (error && !snap) {
    return <p role="alert" className="m-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">데이터를 열지 못했습니다. ({error})</p>;
  }
  if (!snap) return <div className="min-h-screen"><RouteLoading /></div>;

  const { rounds, current, pending } = snap;
  const prepared = Boolean(current && current.targetCount > 0);
  const items: RoundItem[] = rounds.map(({ id, name, count, locked }) => ({ id, name, count, locked }));
  const value: AppState = { ...snap, revision };

  return (
    <AppContext.Provider value={value}>
      <div className="flex min-h-screen">
        <Sidebar mapKey={publicEnv.kakaoJsKey} prepared={prepared} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center gap-2 border-b border-gray-200/70 bg-white px-4 py-3 md:px-8 md:py-4">
            <span className="flex items-center gap-1.5 font-extrabold tracking-tight text-ink md:hidden"><BrandMark size={30} />현장점검</span>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-gray-500 sm:inline">점검 회차</span>
              <RoundSelect rounds={items} currentId={current?.id ?? null} />
            </div>
          </header>
          <UploadHost roundId={current?.id ?? null} roundName={current?.name ?? null} locked={current?.locked ?? false} pending={pending}>
            <Suspense fallback={null}>
              <UploadQuery />
            </Suspense>
            <main className={`flex-1 p-4 md:p-8 ${prepared ? "pb-24 md:pb-8" : ""}`}>{children}</main>
          </UploadHost>
        </div>
        <MobileTabs mapKey={publicEnv.kakaoJsKey} prepared={prepared} />
      </div>
    </AppContext.Provider>
  );
}
