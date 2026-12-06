-- 주소 열 없이 올린 점검지: 좌표 변환을 하지 않음 (지도·경로 없이 목록으로 점검)
alter type geocode_status add value if not exists 'none';
