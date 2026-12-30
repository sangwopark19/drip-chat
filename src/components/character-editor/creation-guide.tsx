"use client";

import Link from "next/link";
import { CREATION_LABELS, creationHref } from "@/lib/creation";
import { Guide, type GuideProps } from "./guide";

export function CreationGuide(props: GuideProps) {
  return <Guide {...props} action={type => (
    <Link href={creationHref(type)} className="-mb-2 flex min-h-11 items-center justify-center border-t pt-1 font-semibold text-primary hover:underline">{CREATION_LABELS[type]}</Link>
  )} />;
}
