/**
 * 순위 목록을 10위 단위로 나눈다 (탐색 탭 RankBoard). from위 앞은 대사 카드로 따로 세우므로 from번째부터 나눈다.
 * 첫 묶음은 다음 10의 배수까지(4~10위), 그 뒤로는 11~20위, 21~30위처럼 끊는다. start는 0부터 센 자리다.
 */
export function rankChunks<T>(items: T[], from: number, size = 10): { start: number; list: T[] }[] {
  const chunks: { start: number; list: T[] }[] = [];
  for (let start = from; start < items.length; ) {
    const end = Math.min(items.length, (Math.floor(start / size) + 1) * size);
    chunks.push({ start, list: items.slice(start, end) });
    start = end;
  }
  return chunks;
}
