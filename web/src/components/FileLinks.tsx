import type { ReactNode } from "react";
import type { RepoFile } from "../data/tasks";

/** GitHub's web editor for a MEDS-DEV file: commits to a branch or, without write access, forks and opens a pull request. */
export function EditLink({ file, children = "Edit on GitHub" }: { file: RepoFile; children?: ReactNode }) {
  return (
    <a
      className="button button--sm button--outline button--primary"
      href={file.edit}
      target="_blank"
      rel="noreferrer"
      title={`Opens ${file.path} in GitHub's editor. Without write access, GitHub forks MEDS-DEV and opens a pull request with your change.`}
    >
      {children}
    </a>
  );
}

export function ViewLink({ file }: { file: RepoFile }) {
  return (
    <a className="button button--sm button--secondary" href={file.blob} target="_blank" rel="noreferrer">
      View on GitHub
    </a>
  );
}
