/* 라이브7080 음악신청 관리 플랫폼 — 배포 연결 설정
 *
 * 지금은 Supabase 프로젝트가 아직 연결되지 않아 비어 있습니다.
 * → 주소에 관계없이 자동으로 체험(데모) 모드로 열립니다. (?demo=1 과 동일)
 *
 * 나중에 Supabase 프로젝트를 연결할 때는 아래 두 값만 채우면 즉시 실전 모드로 전환됩니다.
 *   url     : 'https://<프로젝트>.supabase.co'
 *   anonKey : 공개(publishable) 키 — sb_publishable_... 또는 anon public key
 *
 * ⚠️ 여기에는 공개 키만 둡니다. service_role 키·sb_secret_... 키는 절대 넣지 마세요.
 *    실제 권한 분리(매장별 store_id 격리)는 Supabase DB의 RLS 정책(supabase/schema.sql)이 강제합니다.
 *    먼저 Supabase SQL Editor에서 supabase/schema.sql 전체를 실행해 주세요. (docs/supabase-setup.md)
 */
window.LIVE7080_CONFIG = {
  url: '',
  anonKey: ''
};
