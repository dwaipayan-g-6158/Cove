import { Link } from "wouter";
import { Icon } from "@iconify/react";
import { CoveMark } from "@/components/common";

export default function NotFound() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center px-6 text-center">
      <CoveMark size={44} className="opacity-80" />
      <div className="eyebrow mt-6">404 · uncharted water</div>
      <h1 className="mt-2 font-display text-4xl font-semibold">Nothing moored here</h1>
      <p className="mt-2 max-w-sm text-muted-foreground">This page drifted off, or never existed. Your links are safe back in the harbor.</p>
      <Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground" data-testid="link-404-home"><Icon icon="lucide:anchor" className="h-4 w-4" />Back to Cove</Link>
    </div>
  );
}
