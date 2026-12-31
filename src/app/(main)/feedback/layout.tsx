import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "피드백함", robots: { index: false, follow: false } };

export default function FeedbackLayout({ children }: LayoutProps<"/feedback">) {
  return <PageFrame width="read" className="gap-4">{children}</PageFrame>;
}
