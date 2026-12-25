import { chainLabel, statusLabel, type StepMeta, type StepView, type StepViewStatus } from "../lib/steps";
import { ArrowUpRight, CheckIcon, Spinner, XIcon } from "./Icons";
import { shortenMiddle } from "../lib/format";

function StepGlyph({ status }: { status: StepViewStatus }) {
  switch (status) {
    case "active":
      return <Spinner />;
    case "waiting":
      return <span className="pulse-dot" aria-hidden="true" />;
    case "success":
      return <CheckIcon />;
    case "error":
      return <XIcon />;
    case "blocked":
      return <XIcon />;
    case "info":
      return <span className="info-glyph" aria-hidden="true">i</span>;
    default:
      return <span className="idle-dot" aria-hidden="true" />;
  }
}

export function StepTimeline<T extends string>({
  title,
  subtitle,
  steps,
  state,
}: {
  title: string;
  subtitle?: string;
  steps: StepMeta<T>[];
  state: Record<T, StepView>;
}) {
  return (
    <section className="timeline-panel" aria-label={title} aria-live="polite">
      <header className="panel-head">
        <div>
          <p className="eyebrow">Live progress</p>
          <h3>{title}</h3>
        </div>
        {subtitle && <span className="timeline-note">{subtitle}</span>}
      </header>
      <ol className="timeline">
        {steps.map((meta, index) => {
          const view = state[meta.id];
          const label = chainLabel(view.chain);
          return (
            <li key={meta.id} className={`timeline-step ${view.status}`}>
              <span className="timeline-glyph">
                <StepGlyph status={view.status} />
              </span>
              <div className="timeline-body">
                <div className="timeline-top">
                  <strong>
                    <span className="timeline-index">{String(index + 1).padStart(2, "0")}</span> {meta.label}
                  </strong>
                  <span className={`step-status ${view.status}`}>{statusLabel(view.status)}</span>
                </div>
                {view.detail ? (
                  <p className="timeline-detail">{view.detail}</p>
                ) : (
                  <p className="timeline-detail muted">{meta.hint}</p>
                )}
                {view.explorerUrl && view.hash && (
                  <a className="tx-link" href={view.explorerUrl} target="_blank" rel="noopener noreferrer">
                    <code>{shortenMiddle(view.hash, 10, 6)}</code>
                    <span>{label ?? "View transaction"}</span>
                    <ArrowUpRight />
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
