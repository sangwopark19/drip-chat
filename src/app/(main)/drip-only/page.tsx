import { CollectionPage, genreMetadata } from "@/components/discover/genre-shelf";

export const generateMetadata = () => genreMetadata("drip-only");

export default function DripOnlyPage(props: PageProps<"/drip-only">) {
  return <CollectionPage genre="drip-only" searchParams={props.searchParams} />;
}
