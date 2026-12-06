import "server-only";
import { db } from "@/lib/supabase/server";
import type { ChecklistSpec, ChecklistTemplate } from "./hwpx";

export function missingChecklistSchema(error: { code?: string } | null) {
  return !!error?.code && ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code);
}

export async function readChecklist(roundId: string) {
  const { data, error } = await db().from("checklist_templates").select("file_name, file_path, spec").eq("round_id", roundId).maybeSingle();
  const template: ChecklistTemplate | null = data ? {
    fileName: data.file_name, version: (data.file_path as string).split("/").at(-1)!, spec: data.spec as ChecklistSpec,
  } : null;
  return { template, path: data?.file_path as string | undefined, error };
}
