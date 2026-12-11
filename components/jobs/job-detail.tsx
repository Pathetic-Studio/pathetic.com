"use client";

import { forwardRef, type ReactNode } from "react";
import { PortableText } from "@portabletext/react";
import { formActionButton } from "@/components/ui/button-variants";
import { XButton } from "@/components/ui/close-button";
import TitleText from "@/components/ui/title-text";
import { flipFace } from "@/components/ui/hover-flip";
import { JobApplication } from "./job-application";
import { postingSource } from "./breakout/noticeboard-postings";
import type { JobsSceneJob } from "./jobs-office-scene";
import styles from "./jobs-office-scene.module.css";

function JobStarDivider() {
  const flip = (cell: HTMLElement) => {
    if (cell.firstElementChild) flipFace(cell.firstElementChild, "Y");
  };
  return <div className={styles.starDivider} role="separator">
    {Array.from({ length: 13 }, (_, index) => <span key={index} aria-hidden="true"
      onPointerEnter={event => { if (event.pointerType !== "touch") flip(event.currentTarget); }}
      onPointerUp={event => { if (event.pointerType === "touch") flip(event.currentTarget); }}>
      <svg viewBox="0 0 220.184 115.827" fill="currentColor" focusable="false">
        <path d="M110.092 0L136.081 44.2421L220.184 44.2421L152.144 71.5852L178.133 115.827L110.092 88.4842L42.0514 115.827L68.0407 71.5852L0 44.2421L84.1029 44.2421L110.092 0Z" />
      </svg>
    </span>)}
  </div>;
}

const descriptionComponents = { block: { divider: JobStarDivider } };
const applyClass = formActionButton(styles.detailLink);

export function JobApplicationAction({ job }: { job: JobsSceneJob }) {
  if (postingSource(job) === "pathetic") {
    return <JobApplication key={job.slug} job={job} triggerClass={applyClass} />;
  }
  if (!job.applyUrl) return null;
  const external = job.applyUrl.startsWith("http");
  return <a className={applyClass} href={job.applyUrl} target={external ? "_blank" : undefined}
    rel={external ? "noopener noreferrer" : undefined}>{job.applyLabel || "Apply for this role"}</a>;
}

export function JobDetailContents({ job, sourceLabel, title }: { job: JobsSceneJob; sourceLabel?: string; title?: ReactNode }) {
  const description = job.description?.length ? job.description : null;
  const eyebrow = [sourceLabel, !description && job.team].filter(Boolean).join(" · ");
  return <>
    {eyebrow && <p className={styles.detailTeam}>{eyebrow}</p>}
    {title ?? <TitleText as="h2" variant="stretched" align="left" stretchScaleX={1} overallScale={1}
      className={styles.detailTitle}>{job.title}</TitleText>}
    {description ? (
      <dl className={styles.detailFacts}>
        {job.location && <div><dt>Location</dt><dd>{job.location}</dd></div>}
        {job.team && <div><dt>Team</dt><dd>{job.team}</dd></div>}
        {job.employmentType && <div><dt>Employment type</dt><dd>{job.employmentType}</dd></div>}
      </dl>
    ) : (job.location || job.employmentType) &&
      <p className={styles.detailMeta}>{[job.location, job.employmentType].filter(Boolean).join(" · ")}</p>}
    {sourceLabel && <JobStarDivider />}
    {description
      ? <div className={styles.detailDescription}><PortableText value={description} components={descriptionComponents} /></div>
      : job.summary && <div className={styles.detailCopy} data-job-summary>{job.summary.split(/\n\s*\n/).map((paragraph, i) => <p key={i}>{paragraph}</p>)}</div>}
  </>;
}

/** The same job card in both office experiences. */
export const JobDetail = forwardRef<HTMLElement, { job: JobsSceneJob; onClose(): void; className?: string }>(
  function JobDetail({ job, onClose, className = "" }, ref) {
    return (
      <article ref={ref} className={`${styles.detail} ${className}`} data-active-job={job.key} aria-label={`${job.title} job details`}>
        <XButton className={styles.detailClose} onClick={onClose} aria-label="Close job details" />
        <JobDetailContents job={job} />
        <JobApplicationAction job={job} />
      </article>
    );
  },
);
