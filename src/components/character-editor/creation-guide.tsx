"use client";

import Link from "next/link";
import { CREATION_LABELS, creationHref } from "@/lib/creation";
import { Guide, type GuideProps } from "./guide";

export function CreationGuide(props: GuideProps) {
  return <Guide {...props} action={type => (
    <Link href={creationHref(type)} className="border-t pt-3 text-center font-semibold text-primary hover:underline">{CREATION_LABELS[type]}</Link>
  )} />;
}
