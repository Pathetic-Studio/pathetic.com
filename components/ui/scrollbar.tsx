"use client";

import { useEffect, useRef, type RefObject } from "react";
import styles from "./scrollbar.module.css";

type Props = {
  scrollRef?: RefObject<HTMLElement | null>;
  controls: string;
  label: string;
};

/** An element uses its own native scroll position. The page uses this track on compact or touch viewports. */
export default function Scrollbar({ scrollRef, controls, label }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const thumb = thumbRef.current;
    const panel = scrollRef?.current;
    if (!track || !thumb || (scrollRef && !panel)) return;
    const html = document.documentElement;
    const content = panel ?? html;
    const scroller = panel ?? window;
    const viewport = panel ? null : window.visualViewport;
    const media = panel ? null : matchMedia("(max-width: 1023px), (pointer: coarse)");
    let frame = 0;
    let maximum = 0;
    let travel = 0;
    let thumbHeight = 0;
    let drag: { pointer: number; offset: number } | null = null;

    const updateThumb = () => {
      if (track.hidden || !maximum) return;
      const scrollTop = panel ? panel.scrollTop : window.scrollY;
      const progress = Math.max(0, Math.min(1, scrollTop / maximum));
      thumb.style.transform = `translateY(${progress * travel}px)`;
      track.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
    };
    const measure = () => {
      frame = 0;
      if (media) html.toggleAttribute("data-mobile-scrollbar", media.matches);
      const visibleHeight = panel?.clientHeight ?? viewport?.height ?? window.innerHeight;
      maximum = Math.max(0, content.scrollHeight - content.clientHeight);
      const locked = !panel && (document.body.style.position === "fixed" || html.style.overflow === "hidden");
      track.hidden = media?.matches === false || !visibleHeight || maximum <= 1 || locked;
      if (track.hidden) return;
      if (!panel) {
        track.style.top = `${(viewport?.offsetTop ?? 0) + 2}px`;
        track.style.height = `${Math.max(0, visibleHeight - 4)}px`;
      }
      // clientHeight excludes the outline. Leave the one-pixel padding at both ends.
      const innerHeight = Math.max(0, track.clientHeight - 2);
      const minThumb = Math.min(32, innerHeight / 2);
      thumbHeight = Math.min(innerHeight, Math.max(minThumb, innerHeight * visibleHeight / content.scrollHeight));
      travel = Math.max(0, innerHeight - thumbHeight);
      thumb.style.height = `${thumbHeight}px`;
      updateThumb();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const onScroll = panel ? updateThumb : schedule;
    const moveTo = (clientY: number, offset: number) => {
      if (!travel) return;
      const localY = clientY - track.getBoundingClientRect().top - 2 - offset;
      scroller.scrollTo({ top: Math.max(0, Math.min(1, localY / travel)) * maximum, behavior: "instant" });
      updateThumb();
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      track.focus({ preventScroll: true });
      const bounds = thumb.getBoundingClientRect();
      const onThumb = event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      drag = { pointer: event.pointerId, offset: onThumb ? event.clientY - bounds.top : thumbHeight / 2 };
      track.setPointerCapture(event.pointerId);
      moveTo(event.clientY, drag.offset);
    };
    const move = (event: PointerEvent) => {
      if (drag?.pointer === event.pointerId) moveTo(event.clientY, drag.offset);
    };
    const release = () => { drag = null; };
    const wheel = (event: WheelEvent) => {
      if (!panel || event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? panel.clientHeight : 1;
      panel.scrollTop += event.deltaY * unit;
    };
    const keyDown = (event: KeyboardEvent) => {
      const top = panel ? panel.scrollTop : window.scrollY;
      const page = (panel?.clientHeight ?? window.innerHeight) * .85;
      const positions: Record<string, number> = {
        ArrowDown: top + 80, ArrowUp: top - 80, PageDown: top + page, PageUp: top - page, Home: 0, End: maximum,
      };
      if (!(event.key in positions)) return;
      event.preventDefault();
      scroller.scrollTo({ top: positions[event.key], behavior: "instant" });
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(panel ?? document.body);
    if (panel) {
      for (const child of panel.children) resize.observe(child);
      track.addEventListener("wheel", wheel, { passive: false });
    }
    const lockChanges = panel ? null : new MutationObserver(schedule);
    lockChanges?.observe(document.body, { attributes: true, attributeFilter: ["style"] });
    lockChanges?.observe(html, { attributes: true, attributeFilter: ["style"] });
    media?.addEventListener("change", schedule);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    track.addEventListener("pointerdown", down);
    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", release);
    track.addEventListener("pointercancel", release);
    track.addEventListener("lostpointercapture", release);
    track.addEventListener("keydown", keyDown);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      lockChanges?.disconnect();
      if (!panel) html.removeAttribute("data-mobile-scrollbar");
      media?.removeEventListener("change", schedule);
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      track.removeEventListener("wheel", wheel);
      track.removeEventListener("pointerdown", down);
      track.removeEventListener("pointermove", move);
      track.removeEventListener("pointerup", release);
      track.removeEventListener("pointercancel", release);
      track.removeEventListener("lostpointercapture", release);
      track.removeEventListener("keydown", keyDown);
    };
  }, [scrollRef]);

  return (
    <div ref={trackRef} className={`${styles.track} ${scrollRef ? styles.panel : styles.page}`} hidden
      data-mobile-scroll-track={scrollRef ? undefined : true}
      role="scrollbar" aria-label={label} aria-orientation="vertical"
      aria-controls={controls} aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} tabIndex={0}>
      <div ref={thumbRef} className={styles.thumb} />
    </div>
  );
}
