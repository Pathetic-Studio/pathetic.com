"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import styles from "./jobs-breakout.module.css";

const sessionKey = "pathetic.jobs-breakout.instructions";
let shownWithoutStorage = false;

export function RoomInstructions({ onReady }: { onReady(gesture: boolean): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let seen = shownWithoutStorage;
    try { seen = !!sessionStorage.getItem(sessionKey); }
    catch { /* Use the in-memory flag when storage is unavailable. */ }
    if (seen) { onReady(false); return; }

    const dialogEl = dialog.current!;
    const root = document.documentElement;
    let frame = 0;
    const show = () => {
      if (root.hasAttribute("data-matrix-office-passage")) return;
      observer.disconnect();
      frame = requestAnimationFrame(() => {
        dialogEl.showModal();
        try { sessionStorage.setItem(sessionKey, "1"); }
        catch { shownWithoutStorage = true; }
      });
    };
    const observer = new MutationObserver(show);
    observer.observe(root, { attributes: true, attributeFilter: ["data-matrix-office-passage"] });
    show();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [onReady]);

  const dismiss = () => {
    dialog.current?.close();
    onReady(true);
  };
  return (
    <dialog ref={dialog} className={styles.instructions} aria-labelledby="breakout-instructions"
      onCancel={event => { event.preventDefault(); dismiss(); }}>
      <h2 id="breakout-instructions">Pick a weapon and smash the room to see the jobs.</h2>
      <Button type="button" variant="outline" className={styles.actionButton} onClick={dismiss}>Got it</Button>
    </dialog>
  );
}
