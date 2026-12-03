"use client";

import { useLayoutEffect, useRef, useState } from "react";
import LogoAnimated from "@/components/logo-animated";
import { flipFace } from "@/components/ui/hover-flip";
import styles from "./bingo-footer.module.css";

type Letter = { path: string; x: number; width: number };
const WIDTH = 1575.44;
const HEIGHT = 664.54;

export default function FooterWordmark() {
  const source = useRef<HTMLDivElement>(null);
  const [letters, setLetters] = useState<Letter[]>([]);
  useLayoutEffect(() => {
    const paths = source.current?.querySelectorAll<SVGPathElement>("path");
    if (paths) setLetters(Array.from(paths, (path) => {
      const box = path.getBBox();
      return { path: path.getAttribute("d") || "", x: box.x, width: box.width };
    }));
  }, []);
  const flip = (button: HTMLButtonElement) => {
    const face = button.firstElementChild;
    if (face) flipFace(face, Math.random() < .5 ? "X" : "Y", Math.random() < .5 ? -1 : 1);
  };
  return (
    <div className={styles.wordmark} data-footer-wordmark>
      <div ref={source} className={styles.wordmarkSource} style={{ visibility: letters.length ? "hidden" : "visible" }}>
        <LogoAnimated className="h-full w-full text-current" />
      </div>
      {letters.map((letter, index) => (
        <button
          type="button"
          key={index}
          data-footer-letter={index}
          aria-label={`Flip letter ${"PATHETIC"[index]}`}
          className={styles.letter}
          style={{ left: `${letter.x / WIDTH * 100}%`, width: `${letter.width / WIDTH * 100}%` }}
          onPointerEnter={(event) => { if (event.pointerType !== "touch") flip(event.currentTarget); }}
          onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) flip(event.currentTarget); }}
          onClick={(event) => flip(event.currentTarget)}
        >
          <span className={styles.letterFace}>
            <svg aria-hidden="true" viewBox={`${letter.x} 0 ${letter.width} ${HEIGHT}`} className="h-full w-full overflow-visible">
              <path d={letter.path} fill="currentColor" />
            </svg>
          </span>
        </button>
      ))}
    </div>
  );
}
