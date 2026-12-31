import { genreMetadata } from "@/components/discover/genre-shelf";
import { RankingPage } from "@/components/discover/ranking-view";

export const generateMetadata = () => genreMetadata("gl");

export default function GlPage(props: PageProps<"/gl">) {
  return <RankingPage basePath="/gl" title="GL" pairing="gl" searchParams={props.searchParams} />;
}
