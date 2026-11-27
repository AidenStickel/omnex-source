import type { Project } from "../lib/api";

/** Knowledge base (65, 66) arrives in release 4.3. */
export function KnowledgePanel({ project }: { project: Project }) {
  return (
    <div className="card">
      <h3>Knowledge base</h3>
      <p className="muted">
        Coming in release 4.3: add documents to "{project.name}", search them by keyword and by meaning, and let chats cite
        relevant passages.
      </p>
    </div>
  );
}
