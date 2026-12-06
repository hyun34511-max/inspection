begin;

create table if not exists public.checklist_templates (
  round_id uuid primary key references public.rounds(id) on delete cascade,
  file_name text not null,
  file_path text not null,
  spec jsonb not null
);
alter table public.checklist_templates enable row level security;
revoke all on public.checklist_templates from anon, authenticated;
grant select, insert, update, delete on public.checklist_templates to service_role;

alter table public.inspection_results add column if not exists checklist jsonb;

create or replace function public.block_locked_checklist_template()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and exists (select 1 from public.rounds where id = old.round_id and locked) then
    raise exception '잠긴 회차의 데이터는 수정할 수 없습니다.';
  end if;
  if tg_op <> 'DELETE' and exists (select 1 from public.rounds where id = new.round_id and locked) then
    raise exception '잠긴 회차의 데이터는 수정할 수 없습니다.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;

drop trigger if exists lock_checklist_templates on public.checklist_templates;
create trigger lock_checklist_templates before insert or update or delete on public.checklist_templates
  for each row execute function public.block_locked_checklist_template();

notify pgrst, 'reload schema';
commit;
