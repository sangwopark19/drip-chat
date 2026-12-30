import type { Metadata } from "next";
import { RankingPage } from "@/components/discover/ranking-view";

export const metadata: Metadata = { title: "신작" };

export default function NewPage(props: PageProps<"/new">) {
  return <RankingPage basePath="/new" title="신작" searchParams={props.searchParams} />;
}
