// CK-11643 (Chris, 2026-11-28 and 2026-12-01): a green bar on the free-scan waiting screens, saying what the visitor is waiting for.
// It only moves when the server reports more finished checks, and it is full only when the server says the checks are done. Time passing never
// moves it: while it waits for the visitor, gets no answer or has stopped, it says so. Counts, never a percentage (this screen shows no percentages).

export type ScanProgressProps = {
  finished: number;
  /** How many checks the server says it will run. Absent until the first answer (or from an older server). */
  expected?: number;
  /** At least one answer has arrived. */
  answered: boolean;
  done: boolean;
  /** The checks wait for the confirm click. */
  waiting: boolean;
  /** The page opened from the email (it has the confirm button); otherwise the thank-you screen. */
  emailView: boolean;
  reportSent: boolean;
  /** No answer for STALL_AFTER_MS. */
  stalled: boolean;
  /** The page has stopped asking. */
  gaveUp: boolean;
  seconds: number;
};

export const STALL_AFTER_MS = 15000;

export function progressValue({ finished, expected, done }: Pick<ScanProgressProps, "finished" | "expected" | "done">): number {
  if (done) return 100;
  if (!expected || expected < 1) return 0;
  return Math.min(99, Math.round((100 * finished) / expected));   // full only when the server says done
}

export function progressLabel(p: ScanProgressProps): string {
  const waited = `Waited ${p.seconds} s.`;
  const count = p.expected ? `${Math.min(p.finished, p.expected)} of ${p.expected} checks finished` : `${p.finished} checks finished so far`;
  if (p.gaveUp) return p.emailView ? "This page has stopped checking. Press the button in your email again." : "This screen has stopped checking. Look for our email in your inbox.";
  if (p.waiting && p.answered) return p.emailView ? "Waiting for you: press “Yes, this is my email”." : "Waiting for you: press the confirm button in the email we sent.";
  if (p.stalled) return `No answer for ${STALL_AFTER_MS / 1000} seconds. Still trying. ${waited}`;
  if (!p.answered) return `Opening your results. This usually takes a few seconds. ${waited}`;
  if (!p.done) return `Checking: ${count}. This usually takes a few seconds. ${waited}`;
  if (!p.emailView) return `All checks finished. Next: your report email.`;
  return p.reportSent ? "All checks finished. Your report email has been sent." : "All checks finished. Next: your report email, usually within a few minutes.";
}

export default function ScanProgress(props: ScanProgressProps) {
  const value = progressValue(props);
  const label = progressLabel(props);
  const active = !props.done && !props.waiting && !props.stalled && !props.gaveUp;
  const known = props.done || (props.answered && Boolean(props.expected));
  return (
    <div className="mt-3" data-testid="scan-progress">
      <div
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(known ? { "aria-valuenow": value } : {})}
        aria-valuetext={label}
        className="h-3 w-full overflow-hidden rounded-full border border-border bg-muted"
      >
        {/* The pulse only shows that the page is still asking; it does not move the bar. */}
        <div className={active ? "h-full w-full animate-pulse motion-reduce:animate-none" : "h-full w-full"} style={active ? { backgroundColor: "hsl(var(--brand-green) / 0.18)" } : undefined}>
          <div className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${value}%`, backgroundColor: "hsl(var(--brand-green))" }} />
        </div>
      </div>
      <p className="mt-1 text-center text-xs text-muted-foreground" data-testid="scan-progress-label">{label}</p>
    </div>
  );
}
