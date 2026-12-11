"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import gsap from "gsap";
import { Button } from "@/components/ui/button";
import styles from "./jobs-breakout.module.css";

export type BreakoutMenuName = "Filter" | "View" | "Weapons";

type Props<T extends string> = {
  name: BreakoutMenuName;
  open: boolean;
  disabled: boolean;
  onOpenChange: (name: BreakoutMenuName, open: boolean) => void;
} & ({ options: readonly { value: T; label: string; image?: string }[]; value: T | null; onSelect: (value: T) => void; triggerImage?: string }
  | { children: ReactNode; triggerLabel: string });

function animateDrawer(timeline: gsap.core.Timeline, trigger: HTMLButtonElement, panel: HTMLDivElement,
  list: HTMLDivElement, open: boolean, reduced: boolean) {
  if (!open && !panel.style.visibility) return;
  const buttons = Array.from(list.querySelectorAll("button"));
  const active = buttons.find(item => item.getAttribute("aria-checked") === "true")
    ?? buttons.find(item => item.querySelector("img")?.src === trigger.querySelector("img")?.src)
    ?? buttons[0];
  const others = buttons.filter(item => item !== active);
  // The list wraps upwards from the dock. Animate only the icons, leaving the
  // final layout in place so a changing selection never reflows the other items.
  const dockX = (_: number, item: HTMLButtonElement) => -item.offsetLeft;
  const dockY = (_: number, item: HTMLButtonElement) => list.offsetHeight - item.offsetHeight - item.offsetTop;
  if (open) {
    buttons.forEach(item => item.toggleAttribute("data-anchor", item === active));
    gsap.set(trigger, { opacity: 0 });
    gsap.set(panel, { visibility: "visible" });
    if (buttons.length) gsap.set(buttons, { clearProps: "opacity,transform" });
    if (others.length) timeline.fromTo(others, { x: dockX, y: dockY, scale: .2 }, {
      x: 0, y: 0, scale: 1, duration: .32, stagger: .032, ease: "back.out(1.25)", clearProps: "transform",
    });
  } else {
    if (others.length) timeline.to(others, {
      x: (_: number, item: HTMLButtonElement) => (active?.offsetLeft ?? 0) - item.offsetLeft,
      y: (_: number, item: HTMLButtonElement) => (active?.offsetTop ?? 0) - item.offsetTop,
      scale: .2, opacity: 0, duration: .18, ease: "power2.in",
    }, 0);
    if (active) timeline.to(active, {
      x: dockX, y: dockY, scale: 1, duration: active.hasAttribute("data-anchor") ? .1 : .28, ease: "power3.inOut",
    }, .12);
    timeline.set(panel, { clearProps: "visibility" });
    if (buttons.length) timeline.set(buttons, { clearProps: "opacity,transform" });
    timeline.set(trigger, { clearProps: "opacity" });
  }
  if (reduced) timeline.progress(1);
}

export function BreakoutChoiceMenu<T extends string>(props: Props<T>) {
  const { name, open: requested, disabled, onOpenChange } = props;
  const custom = "children" in props;
  const image = custom ? undefined : props.triggerImage;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const reveal = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const openingIndex = useRef<number | null>(null);
  const [icons, setIcons] = useState<Record<string, boolean>>({});
  const [drawerReady, setDrawerReady] = useState(false);
  const waiting = !custom && name === "Weapons" && props.options.some(item => item.image && icons[item.image] === undefined);
  const open = requested && (name !== "Weapons" || drawerReady);

  // Let the room run while the thumbnails load. A stalled image gets a
  // readable label until it arrives, and late unlocks never close the menu.
  useLayoutEffect(() => {
    if (name !== "Weapons") return;
    if (!requested) { setDrawerReady(false); return; }
    if (!waiting) { setDrawerReady(true); return; }
    const timer = window.setTimeout(() => setDrawerReady(true), 1200);
    return () => window.clearTimeout(timer);
  }, [name, requested, waiting]);

  useLayoutEffect(() => {
    const panel = reveal.current!;
    const choices = list.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeline = gsap.timeline();
    if (name === "Weapons") {
      animateDrawer(timeline, trigger.current!, panel, choices, open, reduced);
    } else {
      timeline.to(panel, { height: open ? "auto" : 0, duration: reduced ? 0 : .24, ease: "power3.out" }, 0);
      timeline.to(choices, { opacity: open ? 1 : 0, y: open || reduced ? 0 : 4, duration: reduced ? 0 : .13 }, open && !reduced ? .04 : 0);
    }
    if (open) {
      const items = choices.querySelectorAll<HTMLButtonElement>("button");
      const selected = choices.querySelector<HTMLElement>('input:checked, [aria-checked="true"]');
      (items[openingIndex.current ?? -1] ?? selected ?? items[0])?.focus({ preventScroll: true });
    }
    openingIndex.current = null;
    return () => { timeline.kill(); };
  }, [name, open]);

  useEffect(() => {
    if (!requested) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) onOpenChange(name, false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, [name, onOpenChange, requested]);

  const close = () => {
    trigger.current?.focus({ preventScroll: true });
    onOpenChange(name, false);
  };

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if (requested && (key === "Escape" || (!custom && key === "Tab"))) {
      if (key === "Escape") event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (custom) return;
    const items = Array.from(list.current!.querySelectorAll<HTMLButtonElement>("button"));
    const grid = name === "Weapons";
    if (grid) items.sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (grid && open && key.startsWith("Arrow")) {
      const current = items[index];
      if (!current) return;
      const vertical = key === "ArrowUp" || key === "ArrowDown";
      const line = items.filter(item => vertical ? item.offsetLeft === current.offsetLeft : item.offsetTop === current.offsetTop);
      const step = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
      next = items.indexOf(line[(line.indexOf(current) + step + line.length) % line.length]);
    }
    else if (key === "ArrowDown") next = (index + 1) % items.length;
    else if (key === "ArrowUp") next = index <= 0 ? items.length - 1 : index - 1;
    else if (open && key === "Home") next = 0;
    else if (open && key === "End") next = items.length - 1;
    else if (open && /^[a-z0-9]$/i.test(key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const ordered = [...items.slice(index + 1), ...items.slice(0, index + 1)];
      const match = ordered.find(item => (item.getAttribute("aria-label") ?? item.textContent)?.trim().toLowerCase().startsWith(key.toLowerCase()));
      if (!match) return;
      next = items.indexOf(match);
    } else return;
    event.preventDefault();
    event.stopPropagation();
    if (open) items[next]?.focus({ preventScroll: true });
    else { openingIndex.current = next; onOpenChange(name, true); }
  };

  return (
    <div ref={root} className={styles.choiceMenu} data-menu={name} data-board-filter={custom || undefined} data-open={open} onKeyDown={handleKeys}
      onBlur={event => { if (requested && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(name, false); }}>
      <Button ref={trigger} id={id} type="button" variant="outline" className={styles.choiceTrigger} disabled={disabled}
        aria-label={image ? name : undefined}
        aria-description={!custom && image ? props.options.find(option => option.value === props.value)?.label : undefined}
        aria-haspopup={custom ? undefined : "menu"} aria-expanded={open} aria-busy={requested && !open ? true : undefined}
        aria-controls={`${id}-options`} onClick={() => onOpenChange(name, !requested)}>
        {image ? <img src={image} alt="" width={64} height={64} draggable={false} /> : custom ? props.triggerLabel : name}
      </Button>
      <div ref={reveal} className={styles.choiceReveal} inert={!open} aria-hidden={!open}>
        <div ref={list} id={`${id}-options`} role={custom ? "group" : "menu"} aria-labelledby={id} className={styles.choiceOptions}>
          {custom ? props.children : props.options.map(option => (
            <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === props.value}
              aria-description={name === "Weapons" && option.value === props.value ? "Equipped. Close drawer" : undefined}
              aria-label={option.image ? option.label : undefined} title={option.image ? option.label : undefined}
              tabIndex={-1} className={styles.choiceOption} onClick={() => { close(); props.onSelect(option.value); }}>
              {option.image && <img src={option.image} alt="" width={56} height={56} draggable={false}
                onLoad={() => setIcons(current => ({ ...current, [option.image!]: true }))}
                onError={() => setIcons(current => ({ ...current, [option.image!]: false }))} />}
              {(!option.image || !icons[option.image]) && <span>{option.label}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
