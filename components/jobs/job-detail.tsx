"use client";

import { forwardRef, type ReactNode } from "react";
import { PortableText } from "@portabletext/react";
import { XButton } from "@/components/ui/close-button";
import TitleText from "@/components/ui/title-text";
import { flipFace } from "@/components/ui/hover-flip";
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
      <span />
    </span>)}
  </div>;
}

const descriptionComponents = { block: { divider: JobStarDivider } };

export function JobApplicationLink({ job }: { job: JobsSceneJob }) {
  if (!job.applyUrl) return null;
  const external = job.applyUrl.startsWith("http");
  return <a className={styles.detailLink} href={job.applyUrl} target={external ? "_blank" : undefined}
    rel={external ? "noopener noreferrer" : undefined}>{job.applyLabel || "Apply for this role"}</a>;
}

export function JobDetailContents({ job, sourceLabel, title }: { job: JobsSceneJob; sourceLabel?: string; title?: ReactNode }) {
  const description = job.description?.length ? job.description : null;
  const eyebrow = [sourceLabel, !description && job.team].filter(Boolean).join(" · ");
  return <>
    {eyebrow && <p className={styles.detailTeam}>{eyebrow}</p>}
    {title ?? <TitleText as="h2" variant="stretched" align="left" stretchScaleX={1} overallScale={1} singleLine="fit"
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
        <JobApplicationLink job={job} />
      </article>
    );
  },
);
