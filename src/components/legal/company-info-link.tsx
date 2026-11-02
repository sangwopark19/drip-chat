/** 사업자등록번호 옆 공정위 사업자정보 공개페이지 링크 (주소가 없으면 그리지 않는다) */
export function CompanyInfoLink({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="ml-1.5 whitespace-nowrap underline underline-offset-2 hover:text-foreground"
    >
      사업자정보 확인
    </a>
  );
}
