import { CollectionPage, genreMetadata } from "@/components/discover/genre-shelf";

export const generateMetadata = () => genreMetadata("romance");

export default function RomancePage(props: PageProps<"/romance">) {
  return <CollectionPage genre="romance" searchParams={props.searchParams} />;
}
