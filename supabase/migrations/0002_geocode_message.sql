-- 2·3단계: 좌표 변환 실패·확인 사유를 사용자에게 보여 주기 위한 열
alter table round_targets add column if not exists geocode_message text;
-- 보조 주소 열(예: 도로명주소가 비었을 때 쓸 지번주소)
alter table round_targets add column if not exists address_alt text;
