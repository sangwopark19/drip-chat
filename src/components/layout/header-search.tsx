import { Suspense } from "react";
import { HeaderSearchField, SearchFieldForm } from "@/components/layout/header-search-field";

/**
 * 데스크톱 상단바 검색창. 검색 화면(/search?q=)으로 클라이언트 이동한다. 길이는 검색 화면과 같게 50자로 자른다.
 * 검색 화면에서는 지금 검색어를 채운다 (데스크톱 검색 화면은 화면 안 검색창 없이 이 창을 쓴다).
 * 주소의 검색어를 읽는 부분은 Suspense 안에 두어 앱 틀의 정적 껍데기를 막지 않는다.
 */
export function HeaderSearch({ className }: { className?: string }) {
  return (
    <Suspense fallback={<SearchFieldForm className={className} />}>
      <HeaderSearchField className={className} />
    </Suspense>
  );
}
