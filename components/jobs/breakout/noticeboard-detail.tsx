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

function boardPose(board: DOMRect | undefined, slot: DOMRect, top: number, angle: number, ratio: number) {
  if (!board?.width || !slot.width || board.right <= 0 || board.bottom <= 0 ||
      board.left >= window.innerWidth || board.top >= window.innerHeight) return null;
  const width = board.width / (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)) / ratio);
  return {
    x: board.left + board.width / 2 - slot.left - slot.width / 2,
    y: board.top + board.height / 2 - top - slot.height / 2,
    scale: width / slot.width,
    rotation: -angle * 180 / Math.PI,
  };
}

export function PostingDetail({ engine, ready, paper, job, returning, onClose, onReturned }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), slot = useRef<HTMLDivElement>(null), lift = useRef<HTMLDivElement>(null);
  const flight = useRef<HTMLDivElement>(null), peel = useRef<PeelFlight | null>(null), generated = useRef<HTMLCanvasElement>(null);
  const details = useRef<HTMLDivElement>(null), backing = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null), actions = useRef<HTMLDivElement>(null);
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
    const artwork = slot.current!, reader = scrollRef.current!;
    const sideBySide = matchMedia("(orientation: landscape)");
    // The pinned artwork sits outside the scrolling area in landscape.
    const scrollFromArtwork = (event: WheelEvent) => {
      if (!sideBySide.matches || event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? reader.clientHeight : 1;
      reader.scrollTop += event.deltaY * unit;
    };
    artwork.addEventListener("wheel", scrollFromArtwork, { passive: false });
    modal.showModal();
    scrim.current = getComputedStyle(modal).backgroundColor;
    firstEntry.current = true;
    return () => {
      artwork.removeEventListener("wheel", scrollFromArtwork);
      modal.close();
      modal.style.removeProperty("background-color");
    };
  }, []);

  useLayoutEffect(() => {
    const modal = dialog.current!, holder = slot.current!, card = lift.current!, copy = details.current!;
    const reader = scrollRef.current!, layer = flight.current!;
    const frame = [backing.current!, close.current!, actions.current, modal.querySelector('[role="scrollbar"]')].filter(Boolean);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (returning) onReturned();
      return;
    }
    const link = modal.parentElement?.querySelector<HTMLAnchorElement>(`[data-posting-key="${CSS.escape(job.key)}"]`);
    const stacked = matchMedia("(orientation: portrait)").matches;
    const board = link?.getBoundingClientRect(), slotRect = holder.getBoundingClientRect();
    const clip = (stacked ? reader : modal).getBoundingClientRect();
    // Once the print has scrolled away, its last visible edge is the start of the flight.
    const top = Math.max(clip.top - slotRect.height, Math.min(clip.bottom, slotRect.top));
    const clipped = slotRect.top < clip.top - 1 || slotRect.bottom > clip.bottom + 1;
    const position = boardPose(board, slotRect, top, design.angle, ratio);
    const flightWidth = Math.max(slotRect.width, board?.width ?? 0);
    const grip = boardGrip(link);
    const timeline = gsap.timeline();
    // A stationary mask uncovers the paper as it peels past the panel edge.
    const panelClip = `inset(${clip.top}px 0px ${window.innerHeight - clip.bottom}px 0px)`;
    const screenClip = "inset(0px 0px 0px 0px)";
    const followSlot = () => {
      const rect = holder.getBoundingClientRect();
      gsap.set(card, { left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };
    const dockCard = () => {
      reader.removeEventListener("scroll", followSlot);
      gsap.set(layer, { clearProps: "position,clipPath" });
      gsap.set(card, { clearProps: "left,top,width,height" });
    };
    if (position) {
      const airborne = layer.style.position === "fixed";
      gsap.set(layer, { position: "fixed" });
      gsap.set(card, { left: slotRect.left, top, width: slotRect.width, height: slotRect.height });
      if (stacked && !returning) reader.addEventListener("scroll", followSlot, { passive: true });
      if (clipped) {
        if (!airborne) gsap.set(layer, { clipPath: returning ? panelClip : screenClip });
        timeline.to(layer, { clipPath: returning ? screenClip : panelClip, duration: .26, ease: "sine.inOut" }, returning ? .03 : .29);
      }
    }
    if (returning) {
      const duration = clipped ? .46 : .38;
      timeline.eventCallback("onComplete", onReturned);
      timeline.to(copy, { opacity: 0, y: 6, duration: .16 }, 0)
        .to(frame, { opacity: 0, duration: .23 }, 0)
        .to(modal, { backgroundColor: "rgba(9,8,13,0)", duration: position ? duration - .03 : .2, ease: "sine.inOut" }, 0);
      if (position) {
        const edge = { x: position.x < 0 ? -.25 : .25, y: (slotRect.top < clip.top ? -.31 : .31) / ratio };
        peel.current?.lift(clipped ? 1.15 : .9, flightWidth, clipped ? edge : grip);
        timeline.to(card, { ...position, opacity: 1, duration, ease: clipped ? "sine.inOut" : "power2.inOut" }, 0)
          .call(() => peel.current?.lift(0, flightWidth), [], duration * .5);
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
      if (position) peel.current?.lift(1.48, flightWidth, grip);
      timeline.to(card, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, duration: position ? .55 : .24, ease: "power3.inOut" }, position ? .02 : 0);
      timeline.call(() => { dockCard(); peel.current?.land(); });
    }
    return () => { timeline.kill(); reader.removeEventListener("scroll", followSlot); };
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
      <div className={styles.postingReader}>
        <div ref={scrollRef} id={copyId} className={styles.postingScroll} tabIndex={0} role="region" aria-labelledby={titleId}>
          <div className={styles.postingContent}>
            <div className={styles.postingArtwork}>
              <div ref={slot} className={styles.postingSlot} data-peeled-sticker>
                <div ref={flight} className={styles.postingFlight}>
                  <div ref={lift} className={styles.postingLift}>
                    <StickerFace jobKey={job.key} design={design} paper={paper} flight={peel} canvasRef={generated} />
                  </div>
                </div>
              </div>
            </div>
            <div ref={details} className={styles.postingDetails}>
              <JobDetailContents job={job} sourceLabel={sourceLabel} title={
                <TitleText id={titleId} as="h2" variant="stretched" size="display" align="left" overallScale={1}
                  className={styles.postingTitle}>{job.title}</TitleText>
              } />
            </div>
          </div>
        </div>
        <Scrollbar scrollRef={scrollRef} controls={copyId} label="Scroll job description" />
      </div>
      {(internal || job.applyUrl) &&
        <div ref={actions} className={styles.postingActions}><JobApplicationAction job={job} /></div>}
    </article>
  </dialog>;
}
