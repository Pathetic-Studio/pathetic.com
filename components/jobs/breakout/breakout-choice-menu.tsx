"use client";

import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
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

export function BreakoutChoiceMenu<T extends string>(props: Props<T>) {
  const { name, open, disabled, onOpenChange } = props;
  const custom = "children" in props;
  const image = custom ? undefined : props.triggerImage;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const reveal = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const openingIndex = useRef<number | null>(null);

  useLayoutEffect(() => {
    const panel = reveal.current!;
    const choices = list.current!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeline = gsap.timeline();
    timeline.to(panel, { height: open ? "auto" : 0, duration: reduced ? 0 : .24, ease: "power3.out" }, 0);
    timeline.to(choices, { opacity: open ? 1 : 0, y: open || reduced ? 0 : 4, duration: reduced ? 0 : .13 }, open && !reduced ? .04 : 0);
    if (open) {
      const items = choices.querySelectorAll<HTMLButtonElement>("button");
      const selected = choices.querySelector<HTMLElement>('input:checked, [aria-checked="true"]');
      (items[openingIndex.current ?? -1] ?? selected ?? items[0])?.focus({ preventScroll: true });
    }
    openingIndex.current = null;
    return () => { timeline.kill(); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) onOpenChange(name, false);
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, [name, onOpenChange, open]);

  const close = () => {
    trigger.current?.focus({ preventScroll: true });
    onOpenChange(name, false);
  };

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if (open && (key === "Escape" || (!custom && key === "Tab"))) {
      if (key === "Escape") event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (custom) return;
    const items = Array.from(list.current!.querySelectorAll<HTMLButtonElement>("button"));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (key === "ArrowDown") next = (index + 1) % items.length;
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
      onBlur={event => { if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(name, false); }}>
      <Button ref={trigger} id={id} type="button" variant="outline" className={styles.choiceTrigger} disabled={disabled}
        aria-label={image ? name : undefined}
        aria-description={!custom && image ? props.options.find(option => option.value === props.value)?.label : undefined}
        aria-haspopup={custom ? undefined : "menu"} aria-expanded={open} aria-controls={`${id}-options`} onClick={() => onOpenChange(name, !open)}>
        {image ? <img src={image} alt="" width={64} height={64} draggable={false} /> : custom ? props.triggerLabel : name}
      </Button>
      <div ref={reveal} className={styles.choiceReveal} inert={!open} aria-hidden={!open}>
        <div ref={list} id={`${id}-options`} role={custom ? "group" : "menu"} aria-labelledby={id} className={styles.choiceOptions}>
          {custom ? props.children : props.options.map(option => (
            <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === props.value}
              aria-description={name === "Weapons" && option.value === props.value ? "Drop this tool" : undefined}
              aria-label={option.image ? option.label : undefined} title={option.image ? option.label : undefined}
              tabIndex={-1} className={styles.choiceOption} onClick={() => { close(); props.onSelect(option.value); }}>
              {option.image ? <img src={option.image} alt="" width={56} height={56} draggable={false} /> : <span>{option.label}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
