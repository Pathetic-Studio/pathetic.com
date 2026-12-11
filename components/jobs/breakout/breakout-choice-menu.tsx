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

type DrawerPositions = Map<string, { x: number; y: number }>;
const position = (item: HTMLButtonElement) => ({ x: item.offsetLeft, y: item.offsetTop });

function animateDrawer(timeline: gsap.core.Timeline, list: HTMLDivElement, open: boolean, before: DrawerPositions | null) {
  const buttons = Array.from(list.querySelectorAll("button"));
  const active = buttons.find(item => item.hasAttribute("data-dock"));
  if (!active) return;
  const others = buttons.filter(item => item !== active);
  const { x, y } = position(active);
  if (open) {
    if (others.length) timeline.fromTo(others, {
      x: (_: number, item: HTMLButtonElement) => x - item.offsetLeft,
      y: (_: number, item: HTMLButtonElement) => y - item.offsetTop, scale: .2,
    }, {
      x: 0, y: 0, scale: 1, duration: .32, stagger: .032, ease: "back.out(1.25)", clearProps: "transform",
    });
  } else {
    const start = before?.get(active.value) ?? { x, y };
    others.forEach(item => {
      const from = before?.get(item.value) ?? position(item);
      timeline.fromTo(item, {
        x: from.x - item.offsetLeft, y: from.y - item.offsetTop, visibility: "visible",
      }, {
        x: start.x - item.offsetLeft, y: start.y - item.offsetTop,
        scale: .2, opacity: 0, duration: .18, ease: "power2.in", clearProps: "opacity,transform,visibility",
      }, 0);
    });
    // Move just the artwork. The dock itself can be tapped again immediately.
    const icon = active.querySelector("img");
    if (icon && (start.x !== x || start.y !== y)) timeline.fromTo(icon, {
      x: start.x - x, y: start.y - y,
    }, { x: 0, y: 0, duration: .28, ease: "power3.inOut", clearProps: "transform" }, .12);
  }
}

export function BreakoutChoiceMenu<T extends string>(props: Props<T>) {
  const { name, open: requested, disabled, onOpenChange } = props;
  const custom = "children" in props;
  const drawer = !custom && name === "Weapons";
  const dock = drawer ? props.options.find(option => option.value === props.value)
    ?? props.options.find(option => option.image === props.triggerImage) ?? props.options[0] : undefined;
  const open = requested && (!drawer || !!dock);
  // The first cell and its hit target survive late thumbnails and selection changes.
  const options = custom ? [] : dock ? [dock, ...props.options.filter(item => item !== dock)] : props.options;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const reveal = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const openingIndex = useRef<number | null>(null);
  const wasOpen = useRef(false);
  const beforeSelection = useRef<DrawerPositions | null>(null);
  const [icons, setIcons] = useState<Record<string, boolean>>({});

  useLayoutEffect(() => {
    const panel = reveal.current!;
    const choices = list.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeline = gsap.timeline();
    if (name === "Weapons") {
      if (!reduced && open !== wasOpen.current) animateDrawer(timeline, choices, open, beforeSelection.current);
      beforeSelection.current = null;
    } else {
      timeline.to(panel, { height: open ? "auto" : 0, duration: reduced ? 0 : .24, ease: "power3.out" }, 0);
      timeline.to(choices, { opacity: open ? 1 : 0, y: open || reduced ? 0 : 4, duration: reduced ? 0 : .13 }, open && !reduced ? .04 : 0);
    }
    if (open && !wasOpen.current) {
      const items = choices.querySelectorAll<HTMLButtonElement>("button");
      const selected = choices.querySelector<HTMLElement>('input:checked, [aria-checked="true"]');
      (items[openingIndex.current ?? -1] ?? selected ?? items[0])?.focus({ preventScroll: true });
    }
    if (!open && wasOpen.current && name === "Weapons" && choices.contains(document.activeElement)) {
      trigger.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
    openingIndex.current = null;
    return () => { if (name === "Weapons") timeline.revert(); else timeline.kill(); };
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
      {!drawer && <Button ref={trigger} id={id} type="button" variant="outline" className={styles.choiceTrigger} disabled={disabled}
        aria-haspopup={custom ? undefined : "menu"} aria-expanded={open}
        aria-controls={`${id}-options`} onClick={() => onOpenChange(name, !requested)}>
        {custom ? props.triggerLabel : name}
      </Button>}
      <div ref={reveal} className={styles.choiceReveal} inert={!drawer && !open} aria-hidden={!drawer && !open}>
        <div ref={list} id={`${id}-options`} role={custom || (drawer && !open) ? "group" : "menu"}
          aria-label={drawer ? name : undefined} aria-labelledby={drawer ? undefined : id} className={styles.choiceOptions}>
          {custom ? props.children : options.map(option => {
            const isDock = option === dock;
            const isTrigger = isDock && !open;
            const image = isTrigger ? props.triggerImage ?? option.image : option.image;
            const label = image === option.image ? option.label : name;
            return <button key={isDock ? "drawer-trigger" : option.value} value={option.value} ref={isDock ? trigger : undefined} type="button"
              data-dock={isDock || undefined} disabled={disabled} inert={drawer && !open && !isDock}
              role={isTrigger ? undefined : "menuitemradio"} aria-checked={isTrigger ? undefined : option.value === props.value}
              aria-haspopup={isTrigger ? "menu" : undefined} aria-expanded={isTrigger ? false : undefined}
              aria-description={isTrigger ? (props.value ? label : undefined) : isDock && props.value ? "Equipped. Close drawer" : undefined}
              aria-label={isTrigger ? name : image ? label : undefined} title={image ? label : undefined}
              tabIndex={isTrigger ? 0 : -1} className={styles.choiceOption} onClick={() => {
                if (isTrigger) { onOpenChange(name, true); return; }
                if (drawer && !isDock) {
                  beforeSelection.current = new Map(Array.from(list.current!.querySelectorAll("button"),
                    item => [item.value, position(item)]));
                }
                close();
                props.onSelect(option.value);
              }}>
              {image && <img src={image} alt="" width={56} height={56} draggable={false}
                onLoad={() => setIcons(current => ({ ...current, [image]: true }))}
                onError={() => setIcons(current => ({ ...current, [image]: false }))} />}
              {(!image || !icons[image]) && <span>{label}</span>}
            </button>;
          })}
        </div>
      </div>
    </div>
  );
}
