/**
 * 이 사이트가 정적 파일로 서빙하는 시드 이미지 경로(`public/seed/`). 시드 캐릭터·배너·크리에이터 그림이 쓴다.
 * 경로 조각은 영문·숫자·_·- 만, 끝은 이미지 확장자만 받아 `..`·쿼리·해시·퍼센트 인코딩을 막는다.
 * 클라이언트 검증과 서버(참조 그림 읽기)가 같은 규칙을 쓴다.
 */
const SEED_IMAGE_PATH = /^\/seed\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:webp|png|jpe?g|svg)$/;

export function isSeedImagePath(url: string) {
  return SEED_IMAGE_PATH.test(url);
}
