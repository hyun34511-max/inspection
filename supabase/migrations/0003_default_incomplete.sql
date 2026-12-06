-- 사용자 결정(2026-12-05): 점검 전 대상지의 기본 상태는 '보류'가 아니라 '미완료'.
alter table round_targets alter column status set default 'incomplete';
-- 이미 올린 대상지 중 결과를 아직 입력하지 않은 '보류' 건은 '미완료'로 바꿈
update round_targets t set status = 'incomplete'
  where t.status = 'on_hold'
    and not exists (select 1 from inspection_results r where r.round_target_id = t.id);
