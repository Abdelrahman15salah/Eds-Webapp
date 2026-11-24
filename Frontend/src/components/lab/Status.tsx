import { Check } from "lucide-react";
import { FLOW, STATUS_LABEL } from "@/lib/lab";

const TONE: Record<string, string> = {
  draft: "",
  submitted: "badge-purple",
  under_review: "badge-purple",
  assigned: "badge-purple",
  in_progress: "badge-purple",
  quality_check: "badge-purple",
  design_ready: "",
  revision_requested: "",
  completed: "",
  cancelled: "",
};

export function StatusBadge({ status }: { status: string }) {
  const color = status === "cancelled" ? "var(--danger)" : status === "completed" ? "var(--success)" : undefined;
  return (
    <span className={`badge ${TONE[status] ?? ""}`} style={color ? { color, borderColor: color } : undefined}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

// Where the case is on its way. A case that needs changes or was cancelled shows that instead of a normal step.
export function StatusTimeline({ status }: { status: string }) {
  const flow = FLOW as readonly string[];
  const index = status === "revision_requested" ? flow.indexOf("design_ready") : flow.indexOf(status);
  if (status === "draft") return <p className="hint">This case is still a draft. It has not been sent yet.</p>;
  return (
    <ol className="timeline" aria-label="Progress">
      {flow.map((s, i) => {
        const state = status === "cancelled" ? "todo" : i < index ? "done" : i === index ? "now" : "todo";
        return (
          <li key={s} data-state={state}>
            <span>{state === "done" ? <Check size={13} /> : i + 1}</span>
            <small>{s === "design_ready" && status === "revision_requested" ? "Changes requested" : STATUS_LABEL[s]}</small>
          </li>
        );
      })}
    </ol>
  );
}
