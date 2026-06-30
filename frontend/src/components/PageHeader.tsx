import type { ReactNode } from "react";

export default function PageHeader({
  index,
  title,
  subtitle,
  actions,
}: {
  index: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="rise mb-8 flex items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <div className="label mb-2 flex items-center gap-2">
          <span className="text-accent">{index}</span>
        </div>
        <h1 className="font-display text-4xl leading-none tracking-tight">{title}</h1>
        {subtitle && <p className="mt-2 max-w-xl text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
