import type { JobsSceneJob } from "../jobs-office-scene";

const artwork = "/images/jobs-breakout/noticeboard/";

export const postingSources = [
  { value: "pathetic", label: "Pathetic jobs" },
  { value: "partner", label: "Partner jobs" },
] as const;
export type JobSource = (typeof postingSources)[number]["value"];
export type PostingFilters = { source: JobSource | null; team: string | null; query: string };
export const allPostings: PostingFilters = { source: null, team: null, query: "" };

export function postingSource(job: JobsSceneJob): JobSource {
  return job.source ?? "pathetic";
}

export function postingType(job: JobsSceneJob) {
  return (job.jobType ?? job.team)?.trim() ?? "";
}

export function filterPostings(jobs: JobsSceneJob[], { source, team, query }: PostingFilters) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return jobs.filter(job => {
    if (source && postingSource(job) !== source) return false;
    if (team && postingType(job) !== team) return false;
    const searchable = [job.title, job.slug?.replace(/-/g, " "), job.jobType, job.team, job.employmentType].join(" ").toLowerCase();
    return words.every(word => searchable.includes(word));
  });
}

export interface PostingDesign {
  print?: { src: string; width: number; height: number };
  width: number;
  height: number;
  angle: number;
  offsetY: number;
}

const paper: PostingDesign = { width: 1.02, height: 1.43, angle: .048, offsetY: .065 };

function sticker(print: NonNullable<PostingDesign["print"]>, width: number, angle: number, offsetY: number): PostingDesign {
  return { print, width, height: width * print.height / print.width, angle, offsetY };
}

const designs: Record<string, PostingDesign> = {
  "project-manager-nyc": sticker({
    src: artwork + "project-manager.webp", width: 864, height: 547,
  }, 1.38, .05, .105),
  "preview-creative-strategist": sticker({
    src: artwork + "creative-strategist.webp", width: 929, height: 1050,
  }, 1.04, -.055, -.075),
  "preview-designer": sticker({
    src: artwork + "designer-die-cut.webp", width: 1608, height: 826,
  }, 1.375, .069, .16),
  "creative-producer": sticker({
    src: artwork + "creative-producer.webp", width: 1472, height: 1081,
  }, 1.27, -.035, -.04),
  "account-manager": sticker({
    src: artwork + "account-manager.webp", width: 1481, height: 1461,
  }, 1.12, .048, .065),
};

export const postingDesign = (job: JobsSceneJob) => designs[job.key] ?? paper;
