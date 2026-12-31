import { genreMetadata } from "@/components/discover/genre-shelf";
import { RankingPage } from "@/components/discover/ranking-view";

export const generateMetadata = () => genreMetadata("bl");

export default function BlPage(props: PageProps<"/bl">) {
  return <RankingPage basePath="/bl" title="BL" pairing="bl" searchParams={props.searchParams} />;
}
