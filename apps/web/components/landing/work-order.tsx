"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";

type Mode = "escrow" | "cash";
type Step = { label: string; actor: string; detail: string };

const SHARED_START: Step[] = [
  {
    label: "Request",
    actor: "You",
    detail: "You describe the job and choose a professional.",
  },
  {
    label: "Accepted",
    actor: "Professional",
    detail:
      "The professional accepts the request and can set a price and a date.",
  },
];

const STEPS: Record<Mode, Step[]> = {
  escrow: [
    ...SHARED_START,
    {
      label: "Paid into escrow",
      actor: "You",
      detail:
        "You pay into escrow. The money is held, and the professional is not paid yet.",
    },
    {
      label: "Released",
      actor: "You",
      detail:
        "When you’re happy with the work, you release the money to the professional. If something is wrong, you can raise a dispute instead.",
    },
  ],
  cash: [
    ...SHARED_START,
    {
      label: "Pay in cash",
      actor: "You",
      detail: "You choose to pay the professional directly, in cash.",
    },
    {
      label: "Confirmed",
      actor: "You and professional",
      detail:
        "You confirm you paid and the professional confirms they received it. Once both have confirmed, the booking is complete.",
    },
  ],
};

const NOTES: Record<Mode, string> = {
  escrow: "Escrow holds your payment until you release it.",
  cash: "Cash jobs are not held in escrow, so there is no payment to release.",
};

const MODES: { value: Mode; label: string }[] = [
  { value: "escrow", label: "Escrow" },
  { value: "cash", label: "Cash" },
];

export function WorkOrder() {
  const uid = useId();
  const [mode, setMode] = useState<Mode>("escrow");
  const [active, setActive] = useState(0);

  const steps = STEPS[mode];
  const last = steps.length - 1;

  return (
    <article className="wo" aria-labelledby={`${uid}-title`}>
      <div className="wo-head">
        <p className="wo-kicker">Sample booking</p>
        <h2 className="wo-title" id={`${uid}-title`}>
          Install two ceiling fans
        </h2>
        <dl className="wo-facts">
          <div>
            <dt>Where</dt>
            <dd>Gwarinpa, Abuja</dd>
          </div>
          <div>
            <dt>Professional</dt>
            <dd>Electrician, verified</dd>
          </div>
          <div>
            <dt>Quoted price</dt>
            <dd className="wo-price">₦38,000</dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>Saturday morning</dd>
          </div>
        </dl>
      </div>

      <div className="wo-tear" aria-hidden="true" />

      <div className="wo-body">
        <fieldset className="wo-pay">
          <legend>How you pay</legend>
          <div className="wo-seg">
            {MODES.map((m) => (
              <label className="wo-opt" key={m.value}>
                <input
                  type="radio"
                  name={`${uid}-pay`}
                  value={m.value}
                  checked={mode === m.value}
                  onChange={() => setMode(m.value)}
                />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <ol className="wo-steps">
          {steps.map((s, i) => {
            const state =
              i < active ? "done" : i === active ? "active" : "todo";
            return (
              <li className="wo-step" data-state={state} key={i}>
                <button
                  type="button"
                  className="wo-step-btn"
                  onClick={() => setActive(i)}
                  aria-current={state === "active" ? "step" : undefined}
                >
                  <span className="wo-dot" aria-hidden="true">
                    {state === "done" && <Check size={14} strokeWidth={3} />}
                  </span>
                  <span className="wo-step-label">
                    {state === "done" && (
                      <span className="sr-only">Completed. </span>
                    )}
                    {s.label}
                  </span>
                  <span className="wo-step-actor">{s.actor}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <p className="wo-detail" aria-live="polite">
          {steps[active].detail}
        </p>

        <div className="wo-foot">
          <p className="wo-note">{NOTES[mode]}</p>
          <button
            type="button"
            className="kr-btn kr-btn--ghost kr-btn--sm"
            onClick={() => setActive((a) => (a === last ? 0 : a + 1))}
          >
            {active === last ? "Start again" : "Next step"}
          </button>
        </div>
      </div>
    </article>
  );
}
