import { NextResponse } from "next/server";
import { db } from "@/lib/supabase/server";
import { getCurrentRound } from "@/lib/rounds/current";
import { STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";
import type { ExportData, ExportRow } from "@/lib/export/build";
import { missingChecklistSchema, readChecklist } from "@/lib/checklist/load";
import { compatibleAnswers } from "@/lib/checklist/hwpx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 현재 회차의 결과 다운로드용 데이터. 엑셀·zip 은 브라우저에서 만듭니다(서버 응답 크기 제한을 피하려고).
export async function GET(req: Request) {
  const round = await getCurrentRound().catch(() => null);
  if (!round) return NextResponse.json({ error: "점검 회차가 없습니다." }, { status: 400 });
  const status = new URL(req.url).searchParams.get("status");
  const only = STATUS_ORDER.includes(status as TargetStatus) ? (status as TargetStatus) : null;

  const supa = db();
  const [{ template: savedTemplate, error: templateError }, { data: batches, error: bErr }] = await Promise.all([
    readChecklist(round.id),
    supa.from("upload_batches").select("id, headers, created_at").eq("round_id", round.id).order("created_at"),
  ]);
  if (bErr || (templateError && !missingChecklistSchema(templateError))) return NextResponse.json({ error: "결과 다운로드에 필요한 정보를 불러오지 못했어요." }, { status: 500 });
  let template = savedTemplate;
  const base = "id, batch_id, row_no, name, raw_data, status, inspection_results(result_text, note, inspected_at, result_photos(id, sort_order))";
  const withChecklist = "id, batch_id, row_no, name, raw_data, status, inspection_results(result_text, note, inspected_at, result_photos(id, sort_order), checklist)";
  const pageSize = 500;
  const pageOf = (offset: number) => {
    let q = supa.from("round_targets").select(template ? withChecklist : base).eq("round_id", round.id)
      .order("row_no").order("id").range(offset, offset + pageSize - 1);
    if (only) q = q.eq("status", only);
    return q;
  };
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    let { data, error } = await pageOf(offset);
    if (offset === 0 && template && missingChecklistSchema(error)) {
      template = null;
      ({ data, error } = await pageOf(offset));
    }
    if (error || !data) return NextResponse.json({ error: "결과를 불러오지 못했어요." }, { status: 500 });
    rows.push(...data);
    if (data.length < pageSize) break;
  }

  // 여러 번 업로드했으면 업로드 순서대로 열을 합침 (같은 이름 열은 한 번만)
  const headers: string[] = [];
  for (const b of batches ?? []) for (const h of (b.headers ?? []) as string[]) if (!headers.includes(h)) headers.push(h);
  const batchOrder = new Map((batches ?? []).map((b, i) => [b.id as string, i]));

  type Res = { result_text: string | null; note: string | null; inspected_at: string | null; checklist?: unknown; result_photos: { id: string; sort_order: number }[] };
  const out: ExportRow[] = (rows ?? [])
    .slice()
    .sort((a, b) => (batchOrder.get(a.batch_id) ?? 0) - (batchOrder.get(b.batch_id) ?? 0) || (a.row_no ?? 0) - (b.row_no ?? 0))
    .map((r) => {
      const res = (Array.isArray(r.inspection_results) ? r.inspection_results[0] : r.inspection_results) as Res | null | undefined;
      return {
        rowNo: r.row_no,
        name: r.name,
        raw: (r.raw_data ?? {}) as Record<string, unknown>,
        status: r.status,
        resultText: res?.result_text ?? "",
        note: res?.note ?? "",
        inspectedAt: res?.inspected_at ?? null,
        photos: (res?.result_photos ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((p) => p.id),
        ...(template ? { checklist: compatibleAnswers(template.spec, res?.checklist) } : {}),
      };
    });
  const body: ExportData = { roundName: round.name, headers, rows: out, template };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
