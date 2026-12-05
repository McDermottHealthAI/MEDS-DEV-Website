import type { ReactNode } from "react";

/**
 * A link into Ask-MEDS. With `href` null (see src/content/links.ts) it renders as a placeholder: the same
 * text, not clickable, marked "soon". Placeholders are hidden unless the style panel's "Ask-MEDS
 * placeholders" option shows them (`html[data-askmeds="show"]` in styles.css).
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
      title="Coming soon (set this link in web/src/content/links.ts)"
      aria-disabled="true"
    >
      {children} <span className="badge badge--soon">soon</span>
    </span>
  );
}
