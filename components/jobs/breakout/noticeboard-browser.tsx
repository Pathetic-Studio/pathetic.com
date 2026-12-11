"use client";

import { useEffect, useLayoutEffect, useRef, type PointerEvent, type RefObject } from "react";
import type { BreakoutEngine } from "./engine";
import type { JobsSceneJob } from "../jobs-office-scene";
import { postingDesign, postingSource, postingSources, type PostingFilters } from "./noticeboard-postings";
import { boardLocationUrl, STOP_AT_FIELD_BEFORE_BOARD } from "./noticeboard-location";
import { StickerFace } from "./sticker-face";
import type { StickerPaper } from "./sticker-paper";
import styles from "./jobs-breakout.module.css";

type Drag = { id: number; x: number; y: number; moved: boolean; time: number; vx: number; vy: number; button: HTMLAnchorElement | null };

export function NoticeboardBrowser({ engine, paper, jobs, filters, activeKey, blocked }: {
  engine: RefObject<BreakoutEngine | null>; paper: RefObject<StickerPaper | null>; jobs: JobsSceneJob[]; filters: PostingFilters; activeKey?: string; blocked: boolean;
}) {
  const region = useRef<HTMLDivElement>(null), prints = useRef<HTMLDivElement>(null);
  const focusedPosting = useRef<HTMLAnchorElement | null>(null);
  const drag = useRef<Drag | null>(null);

  useLayoutEffect(() => {
    engine.current?.setBoardReader(prints.current);
  }, [engine, jobs]);
  useLayoutEffect(() => {
    const scene = engine.current;
    return () => scene?.setBoardReader(null);
  }, [engine]);

  useLayoutEffect(() => {
    if (activeKey) focusedPosting.current = prints.current?.querySelector(`[data-posting-key="${CSS.escape(activeKey)}"]`) ?? null;
  }, [activeKey]);

  useEffect(() => {
    const element = region.current!;
    if (blocked) return;
    const focus = focusedPosting.current?.isConnected ? focusedPosting.current : element;
    focus.focus({ preventScroll: true });
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const horizontal = event.shiftKey && !event.deltaX;
      engine.current?.wheelBoard((horizontal ? event.deltaY : event.deltaX) * unit, (horizontal ? 0 : event.deltaY) * unit);
    };
    const cancel = () => {
      const id = drag.current?.id;
      drag.current = null;
      if (id !== undefined && element.hasPointerCapture(id)) element.releasePointerCapture(id);
      element.style.cursor = ""; delete element.dataset.dragging; engine.current?.stopBoardPan();
    };
    element.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("blur", cancel);
    return () => { cancel(); element.removeEventListener("wheel", wheel); window.removeEventListener("blur", cancel); };
  }, [blocked, engine]);

  function move(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = gesture.x - event.clientX, dy = gesture.y - event.clientY;
    if (!gesture.moved && Math.hypot(dx, dy) < (event.pointerType === "touch" ? 8 : 5)) return;
    const dt = Math.max(10, event.timeStamp - gesture.time);
    gesture.vx = dx / dt; gesture.vy = dy / dt; gesture.moved = true;
    gesture.x = event.clientX; gesture.y = event.clientY; gesture.time = event.timeStamp;
    if (engine.current?.boardCanPan) event.currentTarget.style.cursor = "grabbing";
    event.currentTarget.dataset.dragging = "true";
    engine.current?.panBoard(dx, dy, true);
  }

  return <div ref={region} className={styles.boardBrowser} tabIndex={0} inert={blocked} role="region"
    aria-label="Opportunities noticeboard"
    onPointerDownCapture={event => {
      if (blocked || !event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          event.currentTarget.hasAttribute("data-pin-held") || (event.target as Element).closest("[data-board-pin]")) return;
      if (!engine.current?.pickBoardPigeon(event)) return;
      event.preventDefault();
      event.stopPropagation();
    }}
    onKeyDown={event => {
      if (blocked || event.defaultPrevented) return;
      if (event.key === "Escape" && STOP_AT_FIELD_BEFORE_BOARD) {
        if (!event.repeat) engine.current?.setBoardOpen(false);
        event.preventDefault(); event.stopPropagation(); return;
      }
      const step = event.shiftKey ? 300 : 95;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
        PageUp: [0, -event.currentTarget.clientHeight * .8], PageDown: [0, event.currentTarget.clientHeight * .8],
      };
      if (moves[event.key]) { event.preventDefault(); event.stopPropagation(); engine.current?.wheelBoard(...moves[event.key]); }
    }}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const button = (event.target as HTMLElement).closest<HTMLAnchorElement>("[data-posting-key]");
      focusedPosting.current = button;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId); engine.current?.stopBoardPan();
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, moved: false, vx: 0, vy: 0, button };
    }}
    onPointerMove={move}
    onPointerUp={event => {
      const gesture = drag.current;
      if (!gesture || gesture.id !== event.pointerId) return;
      if (event.clientX !== gesture.x || event.clientY !== gesture.y) move(event);
      drag.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      event.currentTarget.style.cursor = "";
      delete event.currentTarget.dataset.dragging;
      if (gesture.moved) {
        if (event.timeStamp - gesture.time < 90 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          const coast = (v: number) => Math.max(-230, Math.min(230, v * 105));
          engine.current?.panBoard(coast(gesture.vx), coast(gesture.vy));
        }
      } else {
        const job = jobs.find(item => item.key === gesture.button?.dataset.postingKey);
        if (job) engine.current?.openJob(job);
      }
    }}
    onLostPointerCapture={event => { drag.current = null; event.currentTarget.style.cursor = ""; delete event.currentTarget.dataset.dragging; }}
    onPointerCancel={() => { drag.current = null; engine.current?.stopBoardPan(); }}
  >
    <div ref={prints} className={styles.postingLayer}>
      {postingSources.map(({ value, label }) => {
        const members = jobs.filter(job => postingSource(job) === value);
        if (!members.length) return null;
        return <div key={value} role="group" aria-label={label} data-job-source={value}>
          {members.map(job => {
            const design = postingDesign(job);
            const url = boardLocationUrl(new URL(window.location.href), { view: "board", filters, slug: job.slug });
            return <a href={url.pathname + url.search + url.hash} key={job.key} className={styles.postingButton} data-posting-key={job.key} data-transition-ignore
              draggable={false} data-mount={design.print ? "adhesive" : "pin"} aria-label={job.title} aria-haspopup="dialog" aria-expanded={activeKey === job.key}
              onFocus={event => {
                focusedPosting.current = event.currentTarget;
                if (event.currentTarget.matches("[data-keyboard-navigation] :focus-visible")) engine.current?.focusBoardJob(job);
              }}
              onKeyDown={event => {
                if (event.key === " ") { event.preventDefault(); if (!event.repeat) engine.current?.openJob(job); }
              }}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                if (event.detail === 0) engine.current?.openJob(job);
              }}>
              <StickerFace jobKey={job.key} design={design} paper={paper} />
            </a>;
          })}
        </div>;
      })}
      <div data-board-pins role="group" aria-label="Pushpins" aria-describedby="noticeboard-pin-help" />
    </div>
    <p id="noticeboard-pin-help" className="sr-only">Drag a pin, or tap once to pick it up and again to place it. With a keyboard, press Space to pick up or place, use the arrow keys to move, or Escape to cancel.</p>
    {!jobs.length && <p className={styles.emptyBoard} role="status">No matching roles</p>}
  </div>;
}
