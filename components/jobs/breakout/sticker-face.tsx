"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import type { PostingDesign } from "./noticeboard-postings";
import { StickerPaper } from "./sticker-paper";
import styles from "./jobs-breakout.module.css";

type Point = { x: number; y: number };
const grips = new WeakMap<HTMLElement, Point>();
export const boardGrip = (link?: HTMLElement | null) => link ? grips.get(link) : undefined;
export type PeelFlight = { lift(level: number, width: number, from?: Point): void; land(): void };
type Props = { jobKey: string; design: PostingDesign; paper: RefObject<StickerPaper | null>; flight?: RefObject<PeelFlight | null>; canvasRef?: RefObject<HTMLCanvasElement | null> };

export function StickerFace({ jobKey, design, paper, flight, canvasRef }: Props) {
  const stockRef = useRef<HTMLSpanElement>(null), spaceRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const stock = stockRef.current!, space = spaceRef.current!, lifted = !!flight;
    const hit = stock.closest<HTMLElement>("[data-posting-key], [data-peeled-sticker]")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const aspect = design.width / design.height, angle = lifted ? 0 : -design.angle;
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    let alive = true, wanted = false, loading = false, hover = false;
    let travelling: { width: number; from?: Point } | undefined;
    let point: Point | undefined, grip: (Point & { id: number }) | undefined;
    let level = 0, image: HTMLImageElement | HTMLCanvasElement | null = null;
    const findImage = () => stock.querySelector<HTMLImageElement | HTMLCanvasElement>("img, [data-original], [data-print] canvas");
    const allowed = () => alive && wanted && !motion.matches && (lifted || !hit.closest("[inert], [data-dragging=true]"));
    const draw = (renderer: StickerPaper) => {
      if (!allowed() || !image) return;
      renderer.show(stock, space, { image, aspect, jobKey, flightWidth: travelling?.width ?? 0 });
      const contact = travelling ? travelling.from : grip ?? point;
      if (contact) renderer.aim(stock, contact.x, contact.y, level, !!travelling || !!grip);
      else renderer.setLift(stock, level);
    };
    const request = () => {
      wanted = true;
      if (!allowed()) return;
      hit.toggleAttribute("data-sticker-raised", !travelling && level > 0);
      if (loading) return;
      image ??= findImage();
      if (!image || image instanceof HTMLCanvasElement && !image.width) return;
      if (!(image instanceof HTMLImageElement) || image.complete && image.naturalWidth > 0) {
        draw(paper.current ??= new StickerPaper()); return;
      }
      const bitmap = image;
      loading = true;
      void bitmap.decode().then(() => { if (allowed()) draw(paper.current ??= new StickerPaper()); })
        .catch(() => { image = null; }).finally(() => { loading = false; });
    };
    const relax = () => { wanted = false; hit.removeAttribute("data-sticker-raised"); paper.current?.setLift(stock, 0); };
    const position = (e: PointerEvent) => {
      const r = stock.getBoundingClientRect();
      const width = r.width / (Math.abs(cosine) + Math.abs(sine) / aspect);
      const dx = (e.clientX - r.left - r.width / 2) / width, dy = (e.clientY - r.top - r.height / 2) / width;
      return { x: dx * cosine + dy * sine, y: dx * sine - dy * cosine };
    };
    const move = (e: PointerEvent) => {
      if (!e.isPrimary || (!lifted && hit.closest("[inert], [data-dragging=true]"))) return;
      hover = true; point = position(e);
      if (travelling) return;
      if (grip) { paper.current?.pull(stock, point.x - grip.x, point.y - grip.y); return; }
      level = lifted ? 1.12 : .86; request();
    };
    const down = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || travelling) return;
      move(e);
      if (!lifted && point) grips.set(hit, point);
      if (lifted && point && !motion.matches) {
        grip = { id: e.pointerId, ...point }; level = 1.28; request(); hit.setPointerCapture(e.pointerId);
      }
    };
    const leave = () => {
      hover = false;
      if (!grip && !travelling) relax();
    };
    const release = (e: PointerEvent) => {
      if (!grip || grip.id !== e.pointerId) return;
      const id = grip.id; grip = undefined;
      if (hit.hasPointerCapture(id)) hit.releasePointerCapture(id);
      if (e.type === "pointerup" && e.pointerType !== "touch" && hit.matches(":hover")) move(e); else leave();
    };
    const blur = () => { grip = undefined; hover = false; if (!travelling) relax(); };
    const focus = () => {
      if (lifted || !hit.matches("[data-keyboard-navigation] :focus-visible")) return;
      point = { x: .47, y: .47 / aspect }; level = .86; request();
      grips.set(hit, point);
    };
    if (flight) flight.current = {
      lift(value, width, from) { travelling = { width, from }; grip = undefined; level = value; request(); },
      land() { travelling = undefined; if (hover) { level = 1.12; request(); } else relax(); },
    };
    const events = new AbortController(), opts = { signal: events.signal };
    hit.addEventListener("pointerenter", move, opts); hit.addEventListener("pointermove", move, opts);
    hit.addEventListener("pointerdown", down, opts); hit.addEventListener("pointerleave", leave, opts);
    hit.addEventListener("pointerup", release, opts); hit.addEventListener("pointercancel", release, opts);
    hit.addEventListener("lostpointercapture", release, opts); hit.addEventListener("focus", focus, opts);
    hit.addEventListener("blur", blur, opts); window.addEventListener("blur", blur, opts);
    motion.addEventListener("change", () => { if (motion.matches) { relax(); paper.current?.hide(stock); } }, opts);
    return () => {
      alive = false; events.abort(); if (flight) flight.current = null;
      if (grip && hit.hasPointerCapture(grip.id)) hit.releasePointerCapture(grip.id);
      hit.removeAttribute("data-sticker-raised"); paper.current?.hide(stock);
    };
  }, [jobKey, design, paper, flight]);

  return <span ref={stockRef} className={styles.stickerStock} data-sticker-stock>
    <span className={styles.stickerFront} data-print={!design.print && !canvasRef ? true : undefined}>
      {design.print ? <img src={design.print.src} width={design.print.width} height={design.print.height} alt="" draggable={false} />
        : canvasRef ? <canvas ref={canvasRef} width={0} height={0} data-original aria-hidden="true" /> : null}
    </span>
    <span ref={spaceRef} className={styles.paperSpace} aria-hidden="true" />
  </span>;
}
