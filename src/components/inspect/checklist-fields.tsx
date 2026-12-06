import { useId } from "react";
import type { ChecklistAnswer, ChecklistAnswers, ChecklistSpec } from "@/lib/checklist/hwpx";

export function ChecklistFields({ spec, answers, onEdit, disabled }: {
  spec: ChecklistSpec; answers: ChecklistAnswers; onEdit: (id: string, answer: ChecklistAnswer) => void; disabled: boolean;
}) {
  const name = useId();
  const checked = spec.items.filter((item) => answers[item.id]?.o).length;
  const groups: { field: string; items: ChecklistSpec["items"] }[] = [];
  for (const item of spec.items) {
    const last = groups.at(-1);
    if (last?.field === item.field) last.items.push(item);
    else groups.push({ field: item.field, items: [item] });
  }
  return (
    <fieldset disabled={disabled} className="min-w-0 rounded-2xl border border-gray-200 bg-white px-3 pb-3">
      <legend className="px-1 text-sm font-semibold">점검표</legend>
      <p role="status" className="mb-2 text-sm font-semibold tabular-nums text-blue-800">{checked} / {spec.items.length} 항목 체크</p>
      <div className="space-y-3">
        {groups.map(({ field, items }) => (
          <div key={items[0].id} className="min-w-0 rounded-xl border border-gray-200">
            {field && <h3 className="rounded-t-xl bg-blue-50 px-3 py-2 text-sm font-bold text-blue-900">{field}</h3>}
            <div className="divide-y divide-gray-100 px-3">
              {items.map((item) => {
                const answer = answers[item.id] ?? {};
                return <fieldset key={item.id} className="min-w-0 py-3">
                  <legend className="float-left mb-2 w-full break-words text-sm font-semibold text-gray-900">{item.label}</legend>
                  <div className="clear-both flex flex-wrap gap-1.5">
                    {spec.options.map(({ label, col }) => (
                      <label key={col} className="relative cursor-pointer">
                        <input className="peer sr-only" type="radio" name={`${name}-${item.id}`} value={label} checked={answer.o === label}
                          onChange={() => { if (answer.o !== label) onEdit(item.id, { ...answer, o: label }); }}
                          onClick={() => { if (answer.o === label) onEdit(item.id, { ...answer, o: undefined }); }} />
                        <span className="flex min-h-9 items-center rounded-full border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 peer-checked:border-blue-700 peer-checked:bg-blue-700 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-700 peer-disabled:cursor-default">{label}</span>
                      </label>
                    ))}
                  </div>
                  {!!spec.texts.length && <div className="mt-2 grid grid-cols-2 gap-2">
                    {spec.texts.map(({ label, col }) => <label className="min-w-0 text-xs font-medium text-gray-700" key={col}>
                      {label}
                      <input type="text" maxLength={500} value={answer.t?.[label] ?? ""}
                        onChange={(e) => onEdit(item.id, { ...answer, t: { ...answer.t, [label]: e.target.value } })}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-2 py-2 text-base focus-visible:outline-2 focus-visible:outline-blue-700 md:text-sm" />
                    </label>)}
                  </div>}
                </fieldset>;
              })}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
