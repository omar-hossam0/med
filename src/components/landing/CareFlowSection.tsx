"use client";

import { Container } from "@/components/ui/Container";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Check, HeartPulse, FileText, ShieldCheck } from "lucide-react";

/**
 * "Inside a visit" — a three-card workflow that plays itself.
 *
 * The story is the order: 01 the visit is captured, 02 the machine drafts it,
 * 03 the doctor signs it. Rather than asking the reader to scroll or click, the
 * stage runs a 11.4 s loop where each card steps forward in turn — the same
 * sequence every time, like a short film.
 *
 * Implementation notes:
 *  - the loop is pure CSS. Each card runs the SAME keyframe with a 3.8 s delay,
 *    so the phase shift alone produces the 1 -> 2 -> 3 order. No timers, no
 *    re-renders, and it stays in sync with the pulse on the connector.
 *  - the static fan is on `.wf-slot`; the animated step is on `.wf-card`. Two
 *    elements, because one transform cannot be both a fixed rotation and an
 *    animated translateZ.
 *  - colours come from `--wf-*` tokens, so the same markup works in light and
 *    dark without a second component.
 */

const STEPS = [
  {
    id: "capture",
    index: "01",
    icon: HeartPulse,
    title: "Live consultation",
    body: "Consent is captured before anything is recorded.",
    tone: "teal",
  },
  {
    id: "draft",
    index: "02",
    icon: FileText,
    title: "Draft transcript",
    body: "Speech becomes a versioned draft the doctor can correct.",
    tone: "violet",
  },
  {
    id: "approved",
    index: "03",
    icon: ShieldCheck,
    title: "Approved report",
    body: "Nothing is released until a doctor reviews and signs off.",
    tone: "emerald",
  },
] as const;

export function CareFlowSection() {
  return (
    <section id="care-flow" className="scroll-mt-24 overflow-hidden py-20 lg:py-28">
      <Container>
        <SectionHeading
          eyebrow="Inside a visit"
          title={<>One conversation. One clean, approved record.</>}
          subtitle={
            <>
              Medora carries a visit from the first word to the final signed report —
              with a doctor in control at every step.
            </>
          }
        />

        <div className="wf-stage">
          {/* Connector behind the cards, with a pulse that runs with the loop. */}
          <div className="wf-flow" aria-hidden>
            <span className="wf-pulse" />
          </div>

          {STEPS.map(({ id, index, icon: Icon, title, body, tone }) => (
            <div key={id} className={`wf-slot wf-slot--${tone}`}>
              <article className="wf-card">
                <div className="wf-head">
                  <span className="wf-icon">
                    <Icon size={16} aria-hidden />
                  </span>
                  <span className="wf-index">{index}</span>
                </div>

                <h3 className="wf-title">{title}</h3>
                <p className="wf-body">{body}</p>

                <div className="wf-visual">
                  {tone === "teal" && (
                    <div className="wf-wave">
                      {Array.from({ length: 15 }).map((_, i) => (
                        <span
                          key={i}
                          className="wf-bar"
                          style={{ ["--i" as string]: i }}
                        />
                      ))}
                    </div>
                  )}

                  {tone === "violet" && (
                    <div className="wf-lines">
                      {["94%", "78%", "88%", "56%"].map((width, i) => (
                        <span
                          key={i}
                          className="wf-line"
                          style={{ width, ["--i" as string]: i }}
                        />
                      ))}
                    </div>
                  )}

                  {tone === "emerald" && (
                    <div className="wf-approve">
                      <span className="wf-seal">
                        <Check size={15} strokeWidth={3} aria-hidden />
                      </span>
                      <span className="wf-approve-lines">
                        <span className="wf-line wf-line--short" style={{ ["--i" as string]: 0 }} />
                        <span className="wf-line wf-line--shorter" style={{ ["--i" as string]: 1 }} />
                      </span>
                    </div>
                  )}
                </div>
              </article>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
