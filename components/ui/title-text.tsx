// components/ui/title-text.tsx
"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import TypeOnText, { TYPE_ON_SPEEDS } from "@/components/ui/type-on-text";
import { DISPLAY_OUTLINE_WIDTH, SECTION_TITLE_SCALE } from "@/components/ui/text-styles";

type TitleTextVariant = "normal" | "stretched";
type TitleTextAnimation = "none" | "typeOn";
type TitleTextWeight = "regular" | "medium" | "semibold" | "bold" | "black";
type TitleTextOutlinePosition = "center" | "outside";
export type TitleTextSize =
  | "xxl"
  | "xl"
  | "lg"
  | "md"
  | "display"
  | "display-compact"
  | "case-client"
  | "case-project"
  | "what-we-do"
  | "matrix-eyebrow"
  | "matrix-accent"
  | "matrix-talent"
  | "matrix-matrix"
  | "network-eyebrow"
  | "network-lead"
  | "network-main"
  | "network-reach"
  | "network-friends"
  | "belief"
  | "contact-cta";

type Breakpoint = "mobile" | "tablet" | "desktop";

interface TitleTextProps {
  id?: string;
  children: React.ReactNode;
  as?: "h1" | "h2" | "h3" | "h4" | "p";
  variant?: TitleTextVariant;
  animation?: TitleTextAnimation;
  animationSpeed?: number;
  className?: string;
  size?: TitleTextSize;

  // Optional overrides for current viewport
  stretchScaleX?: number;
  overallScale?: number;

  align?: "left" | "center";
  maxChars?: number;

  // Outline toggle
  textOutline?: boolean;

  // Custom colors
  textColor?: string;
  outlineColor?: string;

  // Outline thickness (px)
  outlineWidth?: number;

  // Outside strokes are painted behind the fill so they do not eat into it.
  outlinePosition?: TitleTextOutlinePosition;

  fontWeight?: TitleTextWeight;

  // "fit" scales uniformly. "condense" allows a taller single-line display title.
  singleLine?: boolean | "fit" | "condense";

  // TypeOnText config (only used when animation="typeOn")
  typeOnStart?: string;
  typeOnTrigger?: "scroll" | "immediate";
  typeOnEnabled?: boolean;
  typeOnDelay?: number;
}

const BASE_TEXT_CLASSES = "leading-[1.1] uppercase mx-auto";

const WEIGHT_CLASSES: Record<TitleTextWeight, string> = {
  regular: "font-normal",
  medium: "font-medium",
  semibold: "font-semibold",
  bold: "font-bold",
  black: "font-black",
};

export const SIZE_TEXT_CLASSES: Record<TitleTextSize, string> = {
  md: "text-3xl",
  lg: "text-5xl",
  xl: "text-6xl",
  xxl: "text-5xl lg:text-8xl",
  display: "text-[2rem] sm:text-[2.5rem] lg:text-[3.5rem] lg:leading-[.95]",
  "display-compact": "text-[1.65rem] sm:text-[2.4rem] lg:text-[2.9rem]",
  "case-client": "text-[length:var(--case-client-size,min(44vw,67svh))] leading-[.82] tracking-[-.055em]",
  "case-project": "text-[length:var(--case-project-title-size)] leading-[.98] tracking-[-.045em]",
  "what-we-do": "text-[clamp(3.25rem,6.6vw,7.2rem)] sm:text-[clamp(5.5rem,10vw,10.5rem)] lg:text-[clamp(3.25rem,6.6vw,7.2rem)]",
  "matrix-eyebrow": "text-[clamp(1.3rem,2vw,2.15rem)]",
  "matrix-accent": "text-[clamp(2.6rem,4vw,4.5rem)]",
  "matrix-talent": "text-[clamp(4.4rem,7.2vw,7.25rem)]",
  "matrix-matrix": "text-[clamp(5rem,8vw,8rem)]",
  "network-eyebrow": "text-[clamp(1.15rem,1.55vw,1.7rem)]",
  "network-lead": "text-[clamp(2.5rem,4.6vw,4.8rem)]",
  "network-main": "text-[clamp(5.5rem,10vw,10.5rem)]",
  "network-reach": "text-[2.1rem] sm:text-[3rem] lg:text-[4rem]",
  "network-friends": "text-[3rem] sm:text-[4.5rem] lg:text-[6.4rem]",
  belief: "text-[clamp(4.75rem,12vw,10.75rem)]",
  "contact-cta": "text-[clamp(4rem,11.8vw,11rem)]",
};

export const SCALE_CONFIG: Record<
  TitleTextSize,
  Record<Breakpoint, { stretchScaleX: number; overallScale: number }>
> = {
  xxl: {
    mobile: { stretchScaleX: 0.55, overallScale: 1.5 },
    tablet: { stretchScaleX: 0.55, overallScale: 1.6 },
    desktop: { stretchScaleX: 0.55, overallScale: 2.1 },
  },
  xl: {
    mobile: { stretchScaleX: 0.55, overallScale: 1.2 },
    tablet: { stretchScaleX: 0.55, overallScale: 1.7 },
    desktop: { stretchScaleX: 0.55, overallScale: 2.2 },
  },
  lg: {
    mobile: { stretchScaleX: 0.55, overallScale: 1.5 },
    tablet: { stretchScaleX: 0.55, overallScale: 1.5 },
    desktop: { stretchScaleX: 0.55, overallScale: 1.5 },
  },
  md: {
    mobile: { stretchScaleX: 0.55, overallScale: 1.5 },
    tablet: { stretchScaleX: 0.55, overallScale: 1.5 },
    desktop: { stretchScaleX: 0.55, overallScale: 1.5 },
  },
  display: {
    mobile: { stretchScaleX: 0.68, overallScale: 1 },
    tablet: { stretchScaleX: 0.65, overallScale: 1.08 },
    desktop: { stretchScaleX: 0.62, overallScale: 1.15 },
  },
  "display-compact": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "case-client": {
    mobile: { stretchScaleX: 0.62, overallScale: 1 },
    tablet: { stretchScaleX: 0.62, overallScale: 1 },
    desktop: { stretchScaleX: 0.62, overallScale: 1 },
  },
  "case-project": {
    mobile: { stretchScaleX: 0.65, overallScale: 1 },
    tablet: { stretchScaleX: 0.65, overallScale: 1 },
    desktop: { stretchScaleX: 0.65, overallScale: 1 },
  },
  "what-we-do": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "matrix-eyebrow": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "matrix-accent": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "matrix-talent": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "matrix-matrix": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "network-eyebrow": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "network-lead": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "network-main": {
    mobile: { stretchScaleX: 0.78, overallScale: 1 },
    tablet: { stretchScaleX: 0.78, overallScale: 1 },
    desktop: { stretchScaleX: 0.78, overallScale: 1 },
  },
  "network-reach": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  "network-friends": {
    mobile: { stretchScaleX: 0.8, overallScale: 1 },
    tablet: { stretchScaleX: 0.8, overallScale: 1 },
    desktop: { stretchScaleX: 0.8, overallScale: 1 },
  },
  belief: SECTION_TITLE_SCALE,
  "contact-cta": {
    mobile: { stretchScaleX: 0.76, overallScale: 1 },
    tablet: { stretchScaleX: 0.72, overallScale: 1 },
    desktop: { stretchScaleX: 0.68, overallScale: 1 },
  },
};

function getBreakpoint(width: number): Breakpoint {
  if (width < 768) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

export default function TitleText({
  id,
  children,
  as = "h2",
  variant = "normal",
  animation = "none",
  animationSpeed = TYPE_ON_SPEEDS.standard,
  className,
  size = "md",
  stretchScaleX,
  overallScale,
  align = "center",
  maxChars = 26,
  textOutline = false,
  textColor,
  outlineColor = "white",
  outlineWidth = DISPLAY_OUTLINE_WIDTH,
  outlinePosition = "center",
  fontWeight = "bold",
  singleLine = false,
  typeOnStart,
  typeOnTrigger,
  typeOnEnabled = true,
  typeOnDelay,
}: TitleTextProps) {
  const Tag = as;

  const scaledInnerRef = useRef<HTMLSpanElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const [breakpoint, setBreakpoint] = useState<Breakpoint | null>(null);
  const [baseHeight, setBaseHeight] = useState<number | null>(null);
  const [lineFit, setLineFit] = useState(1);
  const [isReady, setIsReady] = useState(variant !== "stretched");

  const isStretched = variant === "stretched";
  const isTypeOn = animation === "typeOn";

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;

    const measureBreakpoint = () => setBreakpoint(getBreakpoint(window.innerWidth));
    measureBreakpoint();

    window.addEventListener("resize", measureBreakpoint);
    return () => window.removeEventListener("resize", measureBreakpoint);
  }, []);

  const resolvedBreakpoint: Breakpoint = breakpoint ?? "desktop";
  const preset = SCALE_CONFIG[size][resolvedBreakpoint];

  const effectiveStretchScaleX = stretchScaleX ?? preset.stretchScaleX;
  const effectiveOverallScale = overallScale ?? preset.overallScale;
  const fitLine = isStretched && (singleLine === "fit" || singleLine === "condense");
  const widthFit = fitLine ? lineFit : 1;
  const heightFit = singleLine === "condense" ? Math.min(1, widthFit * 1.32) : widthFit;
  const scaleX = effectiveOverallScale * effectiveStretchScaleX * widthFit;
  const scaleY = effectiveOverallScale * heightFit;

  useLayoutEffect(() => {
    if (!isStretched) {
      setBaseHeight(null);
      setIsReady(true);
      return;
    }

    if (typeof window === "undefined") return;
    const el = scaledInnerRef.current;
    const wrapper = wrapperRef.current;
    if (!el) return;

    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      // offsetHeight already excludes transforms. Keep the stretch in place
      // while measuring, including during a type-on or font swap.
      const h = el.offsetHeight;
      if (h > 0) setBaseHeight(h);
      if (fitLine && wrapper?.clientWidth && el.offsetWidth) {
        const inkWidth = el.offsetWidth * effectiveStretchScaleX * effectiveOverallScale;
        setLineFit(Math.min(1, Math.max(1, wrapper.clientWidth - 1) / inkWidth));
      }
    };

    measure();
    const frame = requestAnimationFrame(measure);

    document.fonts?.ready.then(measure);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(el);
      if (fitLine && wrapper) resizeObserver.observe(wrapper);
    }

    setIsReady(true);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
    };
  }, [isStretched, children, size, resolvedBreakpoint, effectiveOverallScale, effectiveStretchScaleX, fitLine]);

  const measuredHeight =
    isStretched && baseHeight != null ? baseHeight * scaleY : null;

  const alignClass = align === "center" ? "text-center" : "text-left";

  const inlineMaxWidthStyle: React.CSSProperties = maxChars
    ? { maxWidth: `${maxChars}ch` }
    : {};

  const safeOutlineWidth = Math.max(0, outlineWidth);
  const renderedOutlineWidth =
    outlinePosition === "outside" ? safeOutlineWidth * 2 : safeOutlineWidth;

  // CSS vars (avoid passing style into TypeOnText)
  const varsStyle: React.CSSProperties = {
    ...(textColor ? ({ ["--tt-fill" as any]: textColor } as React.CSSProperties) : {}),
    ...(textOutline ? ({ ["--tt-stroke" as any]: outlineColor } as React.CSSProperties) : {}),
    ...(textOutline
      ? ({
          ["--tt-stroke-w" as any]: `${renderedOutlineWidth}px`,
          paintOrder: outlinePosition === "outside" ? "stroke fill" : "normal",
        } as React.CSSProperties)
      : {}),
  };

  const fillClass = textColor ? "text-[var(--tt-fill)]" : "";

  const outlineClasses = textOutline
    ? "[-webkit-text-stroke-width:var(--tt-stroke-w)] [-webkit-text-stroke-color:var(--tt-stroke)]"
    : "";

  const tagOutlineClasses = !isTypeOn ? outlineClasses : "";
  const typeOnOutlineClasses = isTypeOn ? outlineClasses : "";

  const content = isTypeOn ? (
    <TypeOnText
      text={String(children)}
      speed={animationSpeed}
      delay={typeOnDelay}
      className={cn(
        fillClass,
        typeOnOutlineClasses,
        singleLine && "!whitespace-nowrap",
      )}
      start={typeOnStart}
      trigger={typeOnTrigger}
      enabled={typeOnEnabled}
    />
  ) : (
    children
  );

  if (!isStretched) {
    return (
      <Tag
        id={id}
        className={cn(
          BASE_TEXT_CLASSES,
          SIZE_TEXT_CLASSES[size],
          WEIGHT_CLASSES[fontWeight],
          singleLine && "whitespace-nowrap",
          alignClass,
          fillClass,
          tagOutlineClasses,
          className,
        )}
        style={{ ...inlineMaxWidthStyle, ...varsStyle }}
      >
        {content}
      </Tag>
    );
  }

  return (
    <div
      ref={wrapperRef}
      className={cn(
        "relative w-full flex",
        align === "center" ? "justify-center" : "justify-start",
        className,
      )}
      style={{
        ["--tt-scale-x" as string]: scaleX,
        ...(fitLine ? { overflowX: "clip", minWidth: 0 } : {}),
        ...(measuredHeight != null ? { height: `${measuredHeight}px` } : {}),
        opacity: isReady ? 1 : 0,
        transition: "opacity 150ms ease-out",
      }}
    >
      <Tag
        id={id}
        className={cn(
          BASE_TEXT_CLASSES,
          SIZE_TEXT_CLASSES[size],
          WEIGHT_CLASSES[fontWeight],
          singleLine && "whitespace-nowrap",
          alignClass,
          fillClass,
          tagOutlineClasses,
        )}
        style={fitLine ? { flex: "none", width: "max-content", marginInline: 0, ...varsStyle } : { ...inlineMaxWidthStyle, ...varsStyle }}
      >
        <span
          ref={scaledInnerRef}
          className="inline-block origin-top will-change-transform"
          style={
            breakpoint
              ? {
                ...varsStyle,
                transform: `scale(${scaleX}, ${scaleY})`,
                ...(fitLine ? { transformOrigin: align === "left" ? "top left" : "top center" } : {}),
              }
              : varsStyle
          }
        >
          {content}
        </span>
      </Tag>
    </div>
  );
}
