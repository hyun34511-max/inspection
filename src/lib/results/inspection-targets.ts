import "server-only";
import { db } from "@/lib/supabase/server";
import type { InspectTarget } from "@/components/inspect/inspect-view";
import { readChecklist, missingChecklistSchema } from "@/lib/checklist/load";
import { compatibleAnswers } from "@/lib/checklist/hwpx";

type SavedResult = {
  result_text: string | null;
  note: string | null;
  inspected_at: string;
  checklist?: unknown;
  result_photos: { id: string; sort_order: number }[] | null;
};

export async function listInspectionTargets(roundId: string) {
  const checklist = await readChecklist(roundId);
  let template = checklist.template;
  const load = (withChecklist: boolean) => db()
    .from("round_targets")
    .select(`id, row_no, name, address_raw, status, inspection_results(result_text, note, inspected_at, result_photos(id, sort_order)${withChecklist ? ", checklist" : ""})`)
    .eq("round_id", roundId)
    .order("row_no")
    .limit(5000);
  let { data, error } = await load(!!template);
  if (template && missingChecklistSchema(error)) {
    template = null;
    ({ data, error } = await load(false));
  }
  const targets: InspectTarget[] = (data ?? []).map((t) => {
    // round_target_id is unique: PostgREST returns one result object or null.
    const r = t.inspection_results as unknown as SavedResult | null;
    return {
      id: t.id,
      rowNo: t.row_no,
      name: t.name,
      address: t.address_raw,
      status: t.status,
      result: r ? {
        resultText: r.result_text ?? "",
        note: r.note ?? "",
        inspectedAt: r.inspected_at,
        ...(template ? { checklist: compatibleAnswers(template.spec, r.checklist) } : {}),
        photos: (r.result_photos ?? []).sort((a, b) => a.sort_order - b.sort_order).map((p) => p.id),
      } : null,
    };
  });
  return { targets, error, template };
}
