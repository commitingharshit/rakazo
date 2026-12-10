import { useLingui } from "@lingui/react/macro";
import { buttonVariants, SectionHeading } from "@rakazo/ui-web";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { WindowChrome } from "../../components/WindowChrome";
import { desktopBridge } from "../../lib/platform/desktop";

export function DirectoryPage({ title, children }: { title: ReactNode; children: ReactNode }) {
  const { t } = useLingui();
  return (
    <div className="flex h-full min-w-0 flex-col bg-background">
      <header className="app-drag flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
        {desktopBridge() ? <WindowChrome /> : null}
        <Link
          to="/app"
          aria-label={t`Back to chats`}
          className={buttonVariants({ variant: "ghost", size: "icon", className: "app-no-drag" })}
        >
          <ChevronLeft aria-hidden="true" />
        </Link>
        <SectionHeading as="h2">{title}</SectionHeading>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </div>
    </div>
  );
}
