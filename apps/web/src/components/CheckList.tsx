import type { TransferChecks } from "@landingcheck/core";
import { CheckIcon, Spinner, XIcon } from "./Icons";

const IDLE_CHECKS = [
  "Mint recipient",
  "Destination caller",
  "forwardRecipient hook data",
  "Address format",
  "Amount",
  "Balance",
  "Recipient account exists",
  "USDC trustline",
];

export function CheckList({ checks, running }: { checks: TransferChecks | null; running?: boolean }) {
  const failures = checks?.failures.length ?? 0;
  return (
    <section className="checks-panel" aria-live="polite" aria-label="Pre-sign safety checks">
      <header className="panel-head">
        <div>
          <p className="eyebrow">Safety gate</p>
          <h3>8 checks before any signature</h3>
        </div>
        {checks ? (
          <span className={`count-pill ${checks.passed ? "ok" : "bad"}`}>
            {checks.passed ? "All clear" : `${failures} blocked`}
          </span>
        ) : (
          <span className="count-pill idle">{running ? "Checking…" : "Not run yet"}</span>
        )}
      </header>

      {checks && (
        <div className={`verdict ${checks.passed ? "ok" : "bad"}`} role="status">
          <span className="verdict-icon">
            {checks.passed ? <CheckIcon /> : <XIcon />}
          </span>
          <div>
            <strong>{checks.passed ? "All 8 checks passed — safe to sign." : `Blocked — ${failures} check${failures === 1 ? "" : "s"} failed.`}</strong>
            <span>
              {checks.passed
                ? "Send is now enabled. Nothing has been signed yet; approving and burning happens only when you press Send."
                : "Nothing was signed or broadcast. Apply the fixes below, then run the checks again."}
            </span>
          </div>
        </div>
      )}

      <ol className="check-list">
        {checks
          ? checks.checks.map((check, index) => (
              <li key={check.id} className={`check-row ${check.status === "pass" ? "pass" : "fail"}`}>
                <span className="check-num">{String(index + 1).padStart(2, "0")}</span>
                <div className="check-body">
                  <div className="check-title">
                    <strong>{check.label}</strong>
                    <span className={`check-tag ${check.status}`}>{check.status === "pass" ? "PASS" : "BLOCK"}</span>
                  </div>
                  <p className="check-detail">{check.detail}</p>
                  {check.fix && (
                    <p className="check-fix">
                      <b>Fix:</b> {check.fix}
                    </p>
                  )}
                </div>
                <span className={`check-icon ${check.status}`}>
                  {check.status === "pass" ? <CheckIcon /> : <XIcon />}
                </span>
              </li>
            ))
          : IDLE_CHECKS.map((label, index) => (
              <li key={label} className="check-row idle">
                <span className="check-num">{String(index + 1).padStart(2, "0")}</span>
                <div className="check-body">
                  <div className="check-title">
                    <strong>{label}</strong>
                  </div>
                </div>
                <span className="check-icon idle">{running ? <Spinner /> : null}</span>
              </li>
            ))}
      </ol>

      <p className="checks-foot">
        The gate reads your Base Sepolia USDC and ETH balances, the Stellar recipient account and its USDC trustline, and validates
        both CCTP bytes32 fields plus the encoded hook data. Any failure disables sending and explains exactly how to fix it.
      </p>
    </section>
  );
}
