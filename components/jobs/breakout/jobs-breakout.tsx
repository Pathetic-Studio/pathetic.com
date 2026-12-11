"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useContactModal, useNewsletterModal } from "@/components/contact/contact-modal-context";
import DevFpsCounter from "@/components/dev-fps-counter";
import { Button } from "@/components/ui/button";
import { BreakoutChoiceMenu, type BreakoutMenuName } from "./breakout-choice-menu";
import { JobDetail } from "../job-detail";
import officeStyles from "../jobs-office-scene.module.css";
import type { JobsSceneJob } from "../jobs-office-scene";
import type { BoardStage, BreakoutEngine, JobLayout, Phase } from "./engine";
import { PostingDetail } from "./noticeboard-detail";
import { NoticeboardBrowser } from "./noticeboard-browser";
import { NoticeboardFilters } from "./noticeboard-filters";
import { allPostings, filterPostings, postingType, type PostingFilters } from "./noticeboard-postings";
import { BOARD_PATH, boardLocationUrl, boardPathSlug, readBoardLocation, STOP_AT_FIELD_BEFORE_BOARD, type BoardLocation } from "./noticeboard-location";
import type { StickerPaper } from "./sticker-paper";
import { RoomInstructions } from "./room-instructions";
import { WEAPONS, type WeaponId } from "./weapon-options";
import styles from "./jobs-breakout.module.css";
import { cancelMatrixOffice } from "@/lib/matrix-office-passage";

const JOB_LAYOUTS = [
  { value: "free", label: "Free float" },
  { value: "grid", label: "Grid" },
  { value: "overhead", label: "Top-down" },
] as const satisfies readonly { value: JobLayout; label: string }[];

const weaponImage = (id: WeaponId) => `/images/jobs-breakout/tools/${id}.webp`;
const weaponOptions = WEAPONS.map(tool => ({ value: tool.id, label: tool.name, image: weaponImage(tool.id) }));

type PostingPalette = Pick<JobsSceneJob, "key" | "panelColor" | "textColor">;

export default function JobsBreakout({ jobs, postingColors, radioSource, presentation, initialLocation }: {
  jobs: JobsSceneJob[]; radioSource: string; presentation: "noticeboard" | "stars"; initialLocation: BoardLocation;
  postingColors?: Promise<PostingPalette[]>;
}) {
  const noticeboard = presentation === "noticeboard";
  const page = useRef<HTMLDivElement>(null);
  const boardButton = useRef<HTMLButtonElement>(null);
  const paper = useRef<StickerPaper | null>(null);
  const host = useRef<HTMLDivElement>(null), engine = useRef<BreakoutEngine | null>(null), detail = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [phase, setPhase] = useState<Phase>("ready");
  const [job, setJob] = useState<JobsSceneJob | null>(() => jobs.find(item => item.slug === initialLocation.slug) ?? null);
  const [palettes, setPalettes] = useState<PostingPalette[]>([]);
  useEffect(() => {
    let current = true;
    void postingColors?.then(colors => { if (current) setPalettes(colors); });
    return () => { current = false; };
  }, [postingColors]);
  const styledJob = useMemo(() => job && { ...job, ...palettes.find(color => color.key === job.key) }, [job, palettes]);
  const [returningToBoard, setReturningToBoard] = useState(false);
  const backRequested = useRef(false);
  const [destroyed, setDestroyed] = useState(0);
  const [weapon, setWeapon] = useState<WeaponId | null>(null);
  const [availableTools, setAvailableTools] = useState<WeaponId[]>([]);
  const [drawerMode, setDrawerMode] = useState(false);
  const [jobLayout, setJobLayout] = useState<JobLayout>("free");
  const [filters, setFilters] = useState<PostingFilters>(initialLocation.filters);
  const [boardStage, setBoardStage] = useState<BoardStage>("field");
  const [openMenu, setOpenMenu] = useState<BreakoutMenuName | null>(null);
  const location = useRef(initialLocation);
  const teams = useMemo(() => [...new Set(jobs.map(postingType).filter(Boolean))], [jobs]);
  const postings = useMemo(() => filterPostings(jobs, filters), [jobs, filters]);
  const filterCount = Number(!!filters.source) + Number(!!filters.team) + Number(!!filters.query.trim());
  const saveLocation = useCallback((next: BoardLocation, replace = false) => {
    const url = boardLocationUrl(new URL(window.location.href), next);
    const fromBoard = next.slug && !location.current.slug && location.current.view === "board";
    location.current = next;
    if (url.href !== window.location.href) {
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(fromBoard ? { fromNoticeboard: true } : null, "", url);
    }
  }, []);
  const closeJob = useCallback(() => {
    if (!noticeboard) { setJob(null); return; }
    if (!location.current.slug || backRequested.current) return;
    if (window.history.state?.fromNoticeboard) {
      backRequested.current = true;
      window.history.back();
    } else {
      saveLocation({ view: "board", filters: location.current.filters }, true);
      setReturningToBoard(true);
    }
  }, [noticeboard, saveLocation]);
  const finishJobReturn = useCallback(() => {
    setJob(null);
    setReturningToBoard(false);
  }, []);
  const changeFilters = (next: PostingFilters) => {
    if (!engine.current?.setJobFilter(next.team, next)) return;
    setFilters(next);
    if (noticeboard) {
      const previous = location.current.filters;
      saveLocation({ view: location.current.view, filters: next }, previous.source === next.source && previous.team === next.team);
    }
  };
  const { isOpen: contactOpen } = useContactModal();
  const { isOpen: newsletterOpen } = useNewsletterModal();

  useEffect(() => {
    const root = page.current!;
    // Dialogs and the board move focus on entry and return, even after a tap.
    // Only navigation keys should opt into keyboard styling. Escape just dismisses.
    const keyboard = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      if (event.key === "Tab" || event.key === "Enter" || event.key === " " || event.key.startsWith("Arrow"))
        root.setAttribute("data-keyboard-navigation", "");
    };
    const pointer = () => root.removeAttribute("data-keyboard-navigation");
    document.addEventListener("keydown", keyboard, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => {
      document.removeEventListener("keydown", keyboard, true);
      document.removeEventListener("pointerdown", pointer, true);
    };
  }, []);

  useEffect(() => {
    let cancelled = false, loaded = false;
    const target = host.current!;
    const onError = () => {
      if (!cancelled) { cancelMatrixOffice(); setFailed(true); }
    };
    const restore = () => {
      backRequested.current = false;
      const slug = boardPathSlug(window.location.pathname);
      if (slug === undefined) return;
      const selected = jobs.find(item => item.slug === slug);
      if (slug && !selected) return;
      const next: BoardLocation = noticeboard ? readBoardLocation(new URLSearchParams(window.location.search), teams, slug) : { view: "office", filters: allPostings };
      const prior = location.current;
      const sameBoard = next.view === prior.view && next.filters.source === prior.filters.source &&
        next.filters.team === prior.filters.team && next.filters.query === prior.filters.query;
      if (loaded && sameBoard && next.slug === prior.slug) return;
      location.current = next;
      if (!sameBoard) setFilters(next.filters);
      setOpenMenu(null);
      if (prior.slug && !next.slug && sameBoard && next.view === "board") {
        setReturningToBoard(true);
      } else {
        setReturningToBoard(false);
        setJob(selected ?? null);
      }
      if (loaded && !sameBoard) engine.current?.restoreBoardLocation(next);
    };
    restore();
    if (noticeboard) window.addEventListener("popstate", restore);
    setReady(false); setFailed(false); setPhase("ready"); setDestroyed(0); setJobLayout("free"); setBoardStage("field");
    void import("./engine").then(({ BreakoutEngine }) => {
      if (cancelled) return;
      try {
        engine.current = new BreakoutEngine(target, jobs, {
          entry: () => location.current,
          ready: () => { if (!cancelled) { loaded = true; setReady(true); } },
          openDrawer: () => { if (!cancelled) setOpenMenu("Weapons"); },
          update: next => {
            if (cancelled) return;
            setPhase(next.phase); setDestroyed(next.destroyed); setBoardStage(next.boardStage);
            setWeapon(next.weapon); setDrawerMode(next.drawerMode); setAvailableTools(next.availableTools);
            if (!loaded || !noticeboard || next.phase === "ready" || next.phase === "escaping") return;
            const reading = next.boardStage === "approaching" || next.boardStage === "reading";
            const view = next.phase === "office" ? "office" : reading ? "board" : "jobs";
            if (view !== location.current.view) saveLocation({ view, filters: view === "office" ? allPostings : location.current.filters });
          },
          job: next => {
            if (cancelled) return;
            if (noticeboard) saveLocation({ view: "board", filters: location.current.filters, slug: next.slug });
            setReturningToBoard(false);
            setJob(next);
          },
          error: onError,
        }, radioSource, presentation);
      } catch { onError(); }
    }).catch(onError);
    return () => {
      cancelled = true; window.removeEventListener("popstate", restore);
      engine.current?.dispose(); engine.current = null; target.querySelectorAll(":scope > canvas").forEach(c => c.remove());
    };
  }, [jobs, radioSource, presentation, noticeboard, teams, saveLocation]);

  useEffect(() => {
    if (noticeboard) document.title = (job?.title ?? "Jobs") + " | Pathetic";
  }, [job, noticeboard]);

  useEffect(() => () => {
    paper.current?.dispose(); paper.current = null;
  }, []);

  useEffect(() => {
    if (ready) engine.current?.setPaused(contactOpen || newsletterOpen);
  }, [contactOpen, newsletterOpen, ready]);

  useEffect(() => {
    if (!job || noticeboard || contactOpen || newsletterOpen) return;
    const position = () => { if (detail.current) engine.current?.positionJobDetail(job, detail.current); };
    const raf = requestAnimationFrame(() => { position(); detail.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true }); });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat) return;
      if (event.target instanceof Element && event.target.closest("[data-job-application]")) return;
      event.preventDefault(); event.stopPropagation(); setJob(null);
    };
    window.addEventListener("resize", position); window.addEventListener("keydown", escape, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", position); window.removeEventListener("keydown", escape, true); };
  }, [job, noticeboard, contactOpen, newsletterOpen]);

  const overlayOpen = contactOpen || newsletterOpen || !!job;
  const escaping = phase === "escaping";
  const progress = escaping || phase === "landscape" ? 100 : Math.max(0, Math.min(100, destroyed));
  const controlsDisabled = !ready || failed || overlayOpen;
  const autoDestructDisabled = controlsDisabled || phase !== "office";
  const returningToField = useRef(false);
  useEffect(() => {
    if (returningToField.current && boardStage === "field" && phase === "landscape") boardButton.current?.focus({ preventScroll: true });
    returningToField.current = boardStage === "leaving";
  }, [boardStage, phase]);
  useEffect(() => {
    setOpenMenu(null);
  }, [overlayOpen, phase, drawerMode]);
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !drawerMode || phase !== "office") return;
    const devTools = document.querySelector("nextjs-portal")?.shadowRoot;
    if (!devTools) return;
    // Keep the local dev badge out of both columns, even on narrow phones.
    const style = document.createElement("style");
    style.textContent = '#devtools-indicator[style*="bottom:"][style*="left:"] { bottom: auto !important; top: calc(76px + env(safe-area-inset-top)) !important; }';
    devTools.append(style);
    return () => style.remove();
  }, [drawerMode, phase]);
  const finishInstructions = useCallback((gesture: boolean) => engine.current?.finishInstructions(gesture), []);
  const changeMenu = useCallback((name: BreakoutMenuName, open: boolean) => {
    if (name === "Weapons") engine.current?.cancelDrawerEntry();
    setOpenMenu(current => open ? name : current === name ? null : current);
  }, []);
  const chooseLayout = (layout: JobLayout) => {
    const selected = engine.current?.setJobLayout(layout);
    if (!selected) return;
    setJobLayout(selected);
    if (selected === "overhead") requestAnimationFrame(() => {
      const meadow = host.current?.parentElement;
      if (meadow?.dataset.jobLayout === "overhead") meadow.focus({ preventScroll: true });
    });
  };
  const resetRoom = () => {
    if (controlsDisabled) return;
    setJob(null); setDestroyed(0); setJobLayout("free"); setFilters(allPostings); setOpenMenu(null);
    engine.current?.reset();
  };

  return (
    <div ref={page} className={styles.page} data-fullscreen-page="jobs" data-presentation={presentation} data-board-stage={boardStage}>
      {initialLocation.view === "office" && weaponOptions.map(item => (
        <link key={item.value} rel="preload" as="image" href={item.image} media="(pointer: coarse), (max-width: 1024px)" />
      ))}
      <div className={styles.sceneScroll} data-job-layout={jobLayout} data-overlay-open={overlayOpen}
        role={jobLayout === "overhead" ? "region" : undefined} aria-label={jobLayout === "overhead" ? "Scrollable job listings" : undefined}
        tabIndex={jobLayout === "overhead" ? 0 : undefined}>
        <div ref={host} className={styles.viewport} data-testid="breakout-scene" data-ready={ready} aria-busy={!ready && !failed}>
          {initialLocation.view === "office" && !ready && !failed && <picture className={styles.officePoster} aria-hidden="true">
            <source media="(pointer: coarse), (max-width: 799px)" srcSet="/images/jobs-breakout/office-entry-touch.webp" />
            <img src="/images/jobs-breakout/office-entry-desktop.webp" alt="" data-office-poster fetchPriority="high" />
          </picture>}
          {noticeboard && boardStage === "reading" && <NoticeboardBrowser engine={engine} paper={paper} jobs={postings} filters={filters} activeKey={job?.key} blocked={overlayOpen} />}
          {job && styledJob && (noticeboard ? <PostingDetail key={job.key} engine={engine} ready={ready} paper={paper} job={styledJob}
            returning={returningToBoard && (failed || (ready && boardStage === "reading"))} onClose={closeJob} onReturned={finishJobReturn} /> :
            <JobDetail ref={detail} job={job} onClose={closeJob} className={styles.jobDetail} />)}
          {!noticeboard && jobs.map((item, i) => <button key={item.key} hidden data-job-index={i} className={officeStyles.jobLabel} aria-expanded={job?.key === item.key} onClick={() => engine.current?.openJob(item)}>{item.title}</button>)}
        </div>
      </div>
      {ready && !failed && phase === "office" && !overlayOpen && <RoomInstructions onReady={finishInstructions} />}
      <div
        className={styles.controls}
        role="group"
        aria-label="Room controls"
        hidden={failed || overlayOpen || (!ready && noticeboard && initialLocation.view !== "office")}
        data-disabled={controlsDisabled}
        data-landscape={phase === "landscape"}
        data-escaping={escaping}
        inert={escaping}
        onPointerDown={() => engine.current?.stopFiring()}
        onPointerMove={event => event.stopPropagation()}
        onPointerUp={event => { event.stopPropagation(); engine.current?.stopFiring(); }}
        onTouchStart={event => event.stopPropagation()}
        onTouchEnd={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
      >
        {phase === "landscape" ? (
          <>
            {noticeboard && boardStage === "reading" && <BreakoutChoiceMenu key="noticeboard-filter" name="Filter" triggerLabel={filterCount ? `Filter (${filterCount})` : "Filter"}
              disabled={controlsDisabled} open={openMenu === "Filter" && !overlayOpen} onOpenChange={changeMenu}>
              <NoticeboardFilters filters={filters} teams={teams} count={postings.length} onChange={changeFilters} />
            </BreakoutChoiceMenu>}
            {!noticeboard && <BreakoutChoiceMenu name="Filter" options={[{ value: "", label: "All" }, ...teams.map(team => ({ value: team, label: team }))]}
              value={filters.team ?? ""} disabled={controlsDisabled} open={openMenu === "Filter" && !overlayOpen} onOpenChange={changeMenu}
              onSelect={value => changeFilters({ ...allPostings, team: value || null })} />}
            {noticeboard && STOP_AT_FIELD_BEFORE_BOARD && <Button ref={boardButton} type="button" variant="outline" className={`${styles.actionButton} ${styles.boardToggle}`}
              disabled={controlsDisabled || boardStage === "leaving"} onClick={() => {
                setOpenMenu(null);
                engine.current?.setBoardOpen(boardStage === "field");
              }}>{boardStage === "field" || boardStage === "leaving" ? "View board" : "Back to field"}</Button>}
            {!noticeboard && <BreakoutChoiceMenu name="View" options={JOB_LAYOUTS} value={jobLayout} disabled={controlsDisabled}
                open={openMenu === "View" && !overlayOpen} onOpenChange={changeMenu} onSelect={chooseLayout} />}
          </>
        ) : (
          <>
            {drawerMode && (phase === "office" || escaping) && <BreakoutChoiceMenu key="office-drawer" name="Weapons"
              triggerImage={weaponImage(weapon ?? "hammer")}
              options={weaponOptions.filter(tool => availableTools.includes(tool.value))}
              value={weapon} disabled={controlsDisabled} open={openMenu === "Weapons"} onOpenChange={changeMenu}
              onSelect={id => engine.current?.selectDrawerTool(id)} />}
            <div className={styles.meter} role="progressbar" aria-label="Destruction" aria-valuemin={0}
              aria-valuemax={100} aria-valuenow={progress} style={{ "--destruction": progress / 100 } as CSSProperties}>
              <span className={styles.meterValue}>{progress}%</span>
              <span className={styles.meterLabel}>Destruction</span>
              <span className={styles.meterTrack}>
                <span className={styles.meterFill} />
              </span>
            </div>
            <Button type="button" variant="outline" className={styles.actionButton} disabled={autoDestructDisabled}
              onClick={() => engine.current?.autoDestruct()}>See Jobs</Button>
          </>
        )}
        <Button type="button" variant="outline" className={styles.actionButton} disabled={controlsDisabled} onClick={resetRoom}>Reset Room</Button>
      </div>
      {process.env.NODE_ENV === "development" && <DevFpsCounter />}
      {failed && <div className={styles.error} role="status">
        <h1>Open roles</h1>
        {jobs.map(item => <a key={item.key} href={`${BOARD_PATH}/${item.slug}`}>{item.title}</a>)}
      </div>}
    </div>
  );
}
