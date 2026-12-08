"use client";

import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
import gsap from "gsap";
import { XButton } from "@/components/ui/close-button";
import Scrollbar from "@/components/ui/scrollbar";
import TitleText from "@/components/ui/title-text";
import { JobApplicationAction, JobDetailContents } from "../job-detail";
import type { JobsSceneJob } from "../jobs-office-scene";
import type { BreakoutEngine } from "./engine";
import { postingDesign, postingSource } from "./noticeboard-postings";
import { boardGrip, StickerFace, type PeelFlight } from "./sticker-face";
import type { StickerPaper } from "./sticker-paper";
import styles from "./jobs-breakout.module.css";

type Props = {
  engine: RefObject<BreakoutEngine | null>; ready: boolean; paper: RefObject<StickerPaper | null>; job: JobsSceneJob;
  returning: boolean; onClose(): void; onReturned(): void;
};

export function PostingDetail({ engine, ready, paper, job, returning, onClose, onReturned }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), slot = useRef<HTMLDivElement>(null), lift = useRef<HTMLDivElement>(null);
  const peel = useRef<PeelFlight | null>(null), generated = useRef<HTMLCanvasElement>(null);
  const details = useRef<HTMLDivElement>(null), backing = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrim = useRef("");
  const firstEntry = useRef(true);
  const design = postingDesign(job);
  const ratio = design.width / design.height;
  const internal = postingSource(job) === "pathetic";
  const sourceLabel = internal ? "Pathetic" : "Partner";
  const titleId = "posting-title-" + job.slug;
  const copyId = "posting-copy-" + job.slug;

  useLayoutEffect(() => {
    const print = generated.current;
    const page = print && engine.current?.boardPrint(job);
    if (!print || !page) return;
    print.width = page.width; print.height = page.height;
    print.getContext("2d")?.drawImage(page, 0, 0);
  }, [engine, ready, job]);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    close.current?.focus({ preventScroll: true });
    scrim.current = getComputedStyle(modal).backgroundColor;
    firstEntry.current = true;
    return () => {
      modal.close();
      modal.style.removeProperty("background-color");
    };
  }, []);

  useLayoutEffect(() => {
    const modal = dialog.current!, holder = slot.current!, card = lift.current!, copy = details.current!;
    const frame = [backing.current!, close.current!];
    const source = () => modal.parentElement?.querySelector<HTMLAnchorElement>(`[data-posting-key="${CSS.escape(job.key)}"]`);
    const dock = () => {
      const link = source();
      if (!link) return null;
      // The inner print carries its curl while the outer mount travels to the panel.
      const r = link.getBoundingClientRect(), dest = holder.getBoundingClientRect();
      if (!r.width || !dest.width || r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) return null;
      const w = r.width / (Math.abs(Math.cos(design.angle)) + Math.abs(Math.sin(design.angle)) / ratio);
      return { x: r.left + r.width / 2 - dest.left - dest.width / 2, y: r.top + r.height / 2 - dest.top - dest.height / 2,
        scale: w / dest.width, rotation: -design.angle * 180 / Math.PI };
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (returning) onReturned();
      return;
    }
    const grip = boardGrip(source()), position = dock();
    const timeline = gsap.timeline();
    if (returning) {
      timeline.eventCallback("onComplete", onReturned);
      timeline.to(copy, { opacity: 0, y: 6, duration: .16 }, 0)
        .to(frame, { opacity: 0, duration: .23 }, 0)
        .to(modal, { backgroundColor: "rgba(9,8,13,0)", duration: position ? .35 : .2, ease: "sine.inOut" }, 0);
      if (position) {
        peel.current?.lift(.9, grip);
        timeline.to(card, { ...position, duration: .38, ease: "power2.inOut" }, 0)
          .call(() => peel.current?.lift(0), [], .19);
      } else timeline.to(card, { opacity: 0, duration: .2 }, 0);
    } else {
      // Forward during a return can continue from the sticker's current position.
      if (firstEntry.current) {
        firstEntry.current = false;
        gsap.set(modal, { backgroundColor: "rgba(9,8,13,0)" });
        gsap.set(frame, { opacity: 0 });
        gsap.set(copy, { opacity: 0, y: 10 });
        gsap.set(card, position ? { ...position, opacity: 1 } : { opacity: 0 });
      }
      timeline.to(modal, { backgroundColor: scrim.current, duration: .32, ease: "sine.out" }, 0)
        .to(frame, { opacity: 1, duration: .28, ease: "sine.out" }, position ? .08 : 0)
        .to(copy, { opacity: 1, y: 0, duration: .26, ease: "power2.out" }, position ? .16 : 0);
      if (position) peel.current?.lift(1.48, grip);
      timeline.to(card, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, duration: position ? .55 : .24, ease: "power3.inOut" }, position ? .02 : 0);
      timeline.call(() => peel.current?.land());
    }
    return () => { timeline.kill(); };
  }, [job.key, design.angle, ratio, returning, onReturned]);

  return <dialog ref={dialog} aria-label={job.title + " job posting"} className={styles.postingDialog}
    data-active-job={job.key} style={{ "--posting-ratio": ratio, "--posting-panel": job.panelColor ?? "#fffdf7",
      "--posting-ink": job.textColor ?? "#171814" } as CSSProperties}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) onClose();
    }}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <article className={styles.postingSpread} aria-labelledby={titleId}>
      <div ref={backing} className={styles.postingBacking} aria-hidden="true" />
      <XButton ref={close} aria-label="Close job details" className={styles.postingClose} onClick={onClose} />
      <div ref={slot} className={styles.postingSlot} data-peeled-sticker>
        <div ref={lift} className={styles.postingLift}>
          <StickerFace jobKey={job.key} design={design} paper={paper} flight={peel} canvasRef={generated} />
        </div>
      </div>
      <div ref={details} className={styles.postingDetails}>
        <div className={styles.postingReader}>
          <div ref={scrollRef} id={copyId} className={styles.postingCopy} tabIndex={0} role="region" aria-labelledby={titleId}>
            <JobDetailContents job={job} sourceLabel={sourceLabel} title={
              <TitleText id={titleId} as="h2" variant="stretched" size="display" align="left" overallScale={1}
                className={styles.postingTitle}>{job.title}</TitleText>
            } />
          </div>
          <Scrollbar scrollRef={scrollRef} controls={copyId} label="Scroll job description" />
        </div>
        {(internal || job.applyUrl) &&
          <div className={styles.postingActions}><JobApplicationAction job={job} /></div>}
      </div>
    </article>
  </dialog>;
}
