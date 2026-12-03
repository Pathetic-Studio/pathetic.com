import type { Metadata } from "next";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { notFound } from "next/navigation";
import JobsBreakout from "@/components/jobs/breakout/jobs-breakout";
import { BREAKOUT_JOBS, jobsWithNoticeboardColors, type NoticeboardColors } from "@/components/jobs/breakout/preview-jobs";
import { readBoardLocation } from "@/components/jobs/breakout/noticeboard-location";
import { postingType } from "@/components/jobs/breakout/noticeboard-postings";
import { OFFICE_RADIO_FALLBACK } from "@/lib/office-radio";

type Params = { role?: string[] };
type PageProps = { params: Promise<Params>; searchParams: Promise<Record<string, string | string[] | undefined>> };

function roleForPath({ role }: Params) {
  if (!role?.length) return undefined;
  const job = role.length === 1 && BREAKOUT_JOBS.find(item => item.slug === role[0]);
  if (!job) notFound();
  return job;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const job = roleForPath(await params);
  return {
    title: { absolute: (job?.title ?? "Jobs") + " — Breakout preview | Pathetic" },
    description: job?.summary?.split("\n")[0],
    robots: { index: false, follow: false },
  };
}

async function loadJobs() {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || !process.env.NEXT_PUBLIC_SANITY_DATASET) return BREAKOUT_JOBS;
  try {
    const { client } = await import("@/sanity/lib/client");
    const { NOTICEBOARD_COLORS_QUERY } = await import("@/sanity/queries/jobs-page");
    const colors = await client.fetch<NoticeboardColors | null>(NOTICEBOARD_COLORS_QUERY, {}, {
      token: process.env.SANITY_API_READ_TOKEN, stega: false, next: { revalidate: 60 }, signal: AbortSignal.timeout(2000),
    });
    return jobsWithNoticeboardColors(colors);
  } catch {
    // The local office and every role link can also be opened offline.
    return BREAKOUT_JOBS;
  }
}

export const dynamic = "force-dynamic";

export default async function JobsBreakoutPreview({ params, searchParams }: PageProps) {
  const job = roleForPath(await params);
  const previewTrack = "/audio/i-want-to-break-free.mp3";
  const localTrack = process.env.NODE_ENV === "development" && existsSync(join(process.cwd(), "public", previewTrack));
  const radioSource = process.env.NEXT_PUBLIC_OFFICE_RADIO_AUDIO_URL ||
    (localTrack ? previewTrack : OFFICE_RADIO_FALLBACK);
  const query = await searchParams;
  const get = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value) ?? null;
  };
  const stars = !job && get("view") === "stars";
  const jobs = stars ? BREAKOUT_JOBS : await loadJobs();
  const initialLocation = readBoardLocation({ get }, jobs.map(postingType).filter(Boolean), job?.slug);
  return <JobsBreakout jobs={jobs} radioSource={radioSource} initialLocation={initialLocation}
    presentation={stars ? "stars" : "noticeboard"} />;
}
