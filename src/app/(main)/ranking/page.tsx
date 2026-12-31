import type { Metadata } from "next";
import { RankingPage as Ranking } from "@/components/discover/ranking-view";

export const metadata: Metadata = { title: "랭킹" };

export default function RankingPage(props: PageProps<"/ranking">) {
  return <Ranking basePath="/ranking" title="랭킹" searchParams={props.searchParams} />;
}
