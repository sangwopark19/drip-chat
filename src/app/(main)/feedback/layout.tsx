import type { Metadata } from "next";

export const metadata: Metadata = { title: "피드백함", robots: { index: false, follow: false } };

export default function FeedbackLayout({ children }: LayoutProps<"/feedback">) {
  return <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-[var(--catalog-gutter)] py-5 sm:gap-6 sm:py-9">{children}</div>;
}
