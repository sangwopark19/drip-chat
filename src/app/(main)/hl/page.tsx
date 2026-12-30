import { genreMetadata } from "@/components/discover/genre-shelf";
import { RankingPage } from "@/components/discover/ranking-view";

export const generateMetadata = () => genreMetadata("hl");

export default function HlPage(props: PageProps<"/hl">) {
  return <RankingPage basePath="/hl" title="HL" pairing="hl" searchParams={props.searchParams} />;
}
