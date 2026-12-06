"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { readWorkbook, type Workbook } from "@/lib/excel/read";
import { detectHeaderRow, suggestColumns, toRecords, type ColumnMap } from "@/lib/excel/parse";
import { IssuesList } from "./issues-list";

type Counts = { pending: number; success: number; multiple: number; failed: number; manual: number };
type Phase = "reading" | "map" | "saving" | "geocoding" | "done";
export type WizardStart = { kind: "file"; file: File } | { kind: "resume"; pending: number } | { kind: "issues" };

const ROLE_LABEL: Record<keyof ColumnMap, string> = { address: "주소", addressAlt: "보조 주소", name: "대상지명", key: "관리번호" };

export function UploadWizard({ roundId, start, onClose }: { roundId: string; start: WizardStart; onClose: () => void }) {
  const initialPending = start.kind === "resume" ? start.pending : 0;
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [wb, setWb] = useState<Workbook | null>(null);
  const [sheet, setSheet] = useState("");
  const [headerRow, setHeaderRow] = useState(0); // 0부터
  const [map, setMap] = useState<ColumnMap>({ address: null, addressAlt: null, name: null, key: null });
  const [phase, setPhase] = useState<Phase>(start.kind === "file" ? "reading" : start.kind === "resume" ? "geocoding" : "done");
  const [noAddress, setNoAddress] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [total, setTotal] = useState(initialPending);
  const [paused, setPaused] = useState(initialPending > 0);
  // 다시 올리면 덮어쓰므로, 이 회차에 이미 있는 데이터 수를 미리 알려 줌
  const [existing, setExisting] = useState<{ targets: number; results: number; photos: number } | null>(null);
  useEffect(() => {
    if (start.kind !== "file") return;
    fetch(`/api/upload?roundId=${encodeURIComponent(roundId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setExisting(d))
      .catch(() => {});
  }, [roundId, start.kind]);

  const parsed = useMemo(() => (wb && sheet ? toRecords(wb.sheets[sheet] ?? [], headerRow) : null), [wb, sheet, headerRow]);
  const emptyAddr = useMemo(() => {
    if (!parsed || !map.address) return 0;
    return parsed.records.filter((r) => !r[map.address!] && !(map.addressAlt && r[map.addressAlt])).length;
  }, [parsed, map]);

  // 상단 버튼에서 고른 파일을 바로 읽음
  useEffect(() => {
    if (start.kind === "file") onFile(start.file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onFile(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return setError("엑셀(.xlsx, .xls) 또는 CSV 파일만 올릴 수 있습니다.");
    if (f.size > 20 * 1024 * 1024) return setError("파일이 20MB를 넘습니다.");
    try {
      const w = await readWorkbook(f);
      // 시트가 여러 개면 주소 열을 찾을 수 있고 데이터가 가장 많은 시트를 고름 (설명용 시트 건너뜀)
      const score = (n: string) => {
        const rows = w.sheets[n] ?? [];
        const r = toRecords(rows, detectHeaderRow(rows));
        return (suggestColumns(r.headers, r.records).address ? 1_000_000 : 0) + r.records.length;
      };
      const first = [...w.sheetNames].sort((a, b) => score(b) - score(a))[0];
      if (!first) return setError("시트를 찾지 못했습니다.");
      setFile(f);
      setWb(w);
      chooseSheet(w, first);
      setPhase("map");
    } catch (e) {
      setError(`파일을 읽지 못했습니다. 암호가 걸려 있거나 손상된 파일일 수 있습니다. (${e instanceof Error ? e.message : e})`);
    }
  }

  function chooseSheet(w: Workbook, name: string) {
    setSheet(name);
    const rows = w.sheets[name] ?? [];
    const h = detectHeaderRow(rows);
    setHeaderRow(h);
    const r = toRecords(rows, h);
    setMap(suggestColumns(r.headers, r.records));
  }

  function changeHeaderRow(oneBased: number) {
    if (!wb) return;
    const h = Math.max(0, Math.min(oneBased - 1, (wb.sheets[sheet]?.length ?? 1) - 1));
    setHeaderRow(h);
    const r = toRecords(wb.sheets[sheet] ?? [], h);
    setMap(suggestColumns(r.headers, r.records));
  }

  async function submit() {
    if (!file || !parsed) return;
    setError(null);
    setPhase("saving");
    const meta = {
      roundId,
      sheetName: sheet,
      headerRow: headerRow + 1,
      headers: parsed.headers,
      columnMap: map,
      rows: parsed.records.map((data, i) => ({ rowNo: parsed.rowNos[i], data })),
    };
    const fd = new FormData();
    fd.append("file", file);
    fd.append("meta", JSON.stringify(meta));
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error ?? `등록 실패 (${res.status})`);
      setPhase("map");
      return;
    }
    // 주소 열 없이 올리면 좌표 변환을 건너뛰고 바로 마침
    if (!map.address) {
      setNoAddress(true);
      setPhase("done");
      router.refresh();
      return;
    }
    setTotal(body.inserted - body.emptyAddress);
    setPhase("geocoding");
    router.refresh();
    await runGeocode();
  }

  async function runGeocode() {
    setPaused(false);
    setError(null);
    for (;;) {
      const res = await fetch("/api/geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roundId }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.counts) setCounts(body.counts);
      if (!res.ok) {
        setError(body.error ?? `좌표 변환 오류 (${res.status})`);
        setPaused(true);
        return;
      }
      if (body.counts.pending === 0 || body.processed === 0) break;
    }
    setPhase("done");
    router.refresh();
  }

  const pending = counts?.pending ?? total;
  const doneCount = Math.max(0, total - pending);
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 100;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {phase === "reading" && !error && <Progress title="파일을 읽는 중…" pct={null} />}
      {phase === "reading" && error && (
        <button type="button" onClick={onClose} className="rounded-full border border-gray-300 px-4 py-2 hover:bg-gray-50">닫기</button>
      )}

      {phase === "map" && wb && parsed && (
        <section className="space-y-4 rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card">
          <h2 className="font-semibold">1. 읽은 내용 확인 <span className="font-normal text-gray-500">· {file?.name}</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {wb.sheetNames.length > 1 && (
              <Field label="시트">
                <select value={sheet} onChange={(e) => chooseSheet(wb, e.target.value)} className={inputCls}>
                  {wb.sheetNames.map((n) => <option key={n}>{n}</option>)}
                </select>
              </Field>
            )}
            <Field label="제목줄 위치 (행 번호)">
              <input type="number" min={1} value={headerRow + 1} onChange={(e) => changeHeaderRow(Number(e.target.value))} className={inputCls} />
            </Field>
            {/* 화면에서는 주소 열과 대상지명 열을 고릅니다 (사용자 요청). 관리번호 열은 제목을 보고 자동으로 잡아 저장합니다. */}
            <Field label="주소 열 (없으면 비워 두세요)">
              <select value={map.address ?? ""} onChange={(e) => setMap({ ...map, address: e.target.value || null, name: map.name === e.target.value ? null : map.name })} className={inputCls}>
                <option value="">주소 없음 (목록으로만 점검)</option>
                {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </Field>
            <Field label="대상지명 열 (목록에 보일 이름)">
              <select value={map.name ?? ""} onChange={(e) => setMap({ ...map, name: e.target.value || null })} className={inputCls}>
                <option value="">선택 안 함 (행의 앞쪽 값 3개로 표시)</option>
                {parsed.headers.filter((h) => h !== map.address).map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </Field>
          </div>

          <p className="text-sm text-gray-700">
            데이터 <b>{parsed.records.length.toLocaleString()}행</b>을 읽었습니다 (엑셀 {parsed.firstRowNo}행부터).
            {!map.address && <span className="text-amber-700"> 주소 열을 고르지 않으면 지도·경로 기능 없이 목록으로만 점검합니다.</span>}
            {map.address && emptyAddr > 0 && <span className="text-amber-700"> 주소가 빈 행 {emptyAddr}건은 ‘주소 오류’로 등록됩니다.</span>}
            {parsed.records.length > 5000 && <span className="text-red-700"> 5,000행을 넘어 올릴 수 없습니다. 파일을 나눠 주세요.</span>}
          </p>

          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="min-w-full text-xs">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-2 py-2 text-left font-medium text-gray-500">행</th>
                  {parsed.headers.map((h) => {
                    const role = map.address === h ? ("address" as const) : map.name === h ? ("name" as const) : undefined;
                    return (
                      <th key={h} className={`whitespace-nowrap px-2 py-2 text-left font-medium ${role ? "bg-blue-50 text-blue-900" : "text-gray-600"}`}>
                        {h}
                        {role && <span className="ml-1 rounded bg-blue-700 px-1 text-[10px] text-white">{ROLE_LABEL[role]}</span>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {parsed.records.slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-2 py-1.5 text-gray-400">{parsed.rowNos[i]}</td>
                    {parsed.headers.map((h) => <td key={h} className="max-w-64 truncate px-2 py-1.5">{r[h]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.records.length > 8 && <p className="text-xs text-gray-500">처음 8행만 보여 줍니다.</p>}

          {existing && existing.targets > 0 && (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              이 회차에 이미 대상지 <b>{existing.targets.toLocaleString()}곳</b>
              {existing.results > 0 && <>과 입력한 결과 <b>{existing.results.toLocaleString()}건</b></>}
              {existing.photos > 0 && <>, 사진 <b>{existing.photos.toLocaleString()}장</b></>}이 있습니다.
              등록하면 모두 지워지고 이 파일 내용으로 새로 바뀝니다.
            </p>
          )}
          <button type="button" onClick={submit}
            disabled={parsed.records.length === 0 || parsed.records.length > 5000}
            className="rounded-full bg-ink px-4 py-2.5 font-semibold text-white hover:bg-ink-soft disabled:opacity-50">
            등록하기
          </button>
        </section>
      )}

      {phase === "saving" && <Progress title="원본 파일과 대상지를 저장하는 중…" pct={null} />}

      {(phase === "geocoding" || (phase === "done" && start.kind !== "issues" && !noAddress)) && (
        <section className="space-y-3 rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card">
          {phase === "geocoding" ? (
            <Progress title={paused ? "좌표 변환이 멈춰 있습니다" : "주소를 좌표로 바꾸는 중…"} pct={pct} sub={`${doneCount.toLocaleString()} / ${total.toLocaleString()}곳`} />
          ) : (
            <h2 className="font-semibold text-green-800">등록과 좌표 변환을 마쳤습니다.</h2>
          )}
          {counts && (
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <li className="text-gray-500">이 회차 전체 기준</li>
              <li>변환 성공 <b className="tabular-nums">{(counts.success + counts.manual).toLocaleString()}</b></li>
              <li className="text-amber-700">후보 여러 개 <b className="tabular-nums">{counts.multiple.toLocaleString()}</b></li>
              <li className="text-red-700">실패 <b className="tabular-nums">{counts.failed.toLocaleString()}</b></li>
              {counts.pending > 0 && <li className="text-gray-600">대기 <b className="tabular-nums">{counts.pending.toLocaleString()}</b></li>}
            </ul>
          )}
          {paused && (
            <button type="button" onClick={() => { setPhase("geocoding"); runGeocode(); }}
              className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-ink-soft">
              변환 {initialPending > 0 && !counts ? "이어서 하기" : "다시 시도"}
            </button>
          )}
        </section>
      )}

      {phase === "done" && noAddress && (
        <section className="space-y-1 rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card">
          <h2 className="font-semibold text-green-800">등록을 마쳤습니다.</h2>
          <p className="text-sm text-gray-600">주소 열 없이 등록해서 지도·경로 기능은 쓸 수 없습니다. ‘대상지 지도’의 목록이나 ‘점검 결과 입력’에서 대상지를 골라 점검하세요.</p>
        </section>
      )}

      {phase === "done" && !noAddress && (
        <section className="rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card">
          {start.kind !== "issues" && <h2 className="mb-3 font-semibold">3. 주소 오류 확인</h2>}
          <IssuesList roundId={roundId} />
        </section>
      )}
    </div>
  );
}

const inputCls = "mt-1 w-full rounded-xl border border-gray-300 bg-white px-2 py-2 text-sm";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      {children}
    </label>
  );
}

function Progress({ title, pct, sub }: { title: string; pct: number | null; sub?: string }) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm"><span className="font-semibold">{title}</span>{sub && <span className="tabular-nums text-gray-600">{sub}</span>}</div>
      <div className="h-2.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full bg-blue-700 transition-all ${pct === null ? "w-1/3 animate-pulse" : ""}`} style={pct === null ? undefined : { width: `${pct}%` }} />
      </div>
    </div>
  );
}
