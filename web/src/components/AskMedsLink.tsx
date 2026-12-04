import type { ReactNode } from "react";

/**
 * A link into Ask-MEDS. With `href` null (see src/content/links.ts) it renders as a visible placeholder:
 * the same text, not clickable, marked "coming soon", so the spot is reserved and easy to find.
 */
export function AskMedsLink({
  href,
  children,
  className = "",
}: {
  href: string | null;
  children: ReactNode;
  className?: string;
}) {
  if (href)
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        {children}
      </a>
    );
  return (
    <span
      className={`askmeds-placeholder ${className}`}
      title="Placeholder: set this Ask-MEDS link in web/src/content/links.ts"
      aria-disabled="true"
    >
      {children} <span className="badge badge--soon">coming soon</span>
    </span>
  );
}
