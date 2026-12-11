import type { Metadata } from "next";
import { notFound } from "next/navigation";
import JobsBreakout from "@/components/jobs/breakout/jobs-breakout";
import { BREAKOUT_JOBS, jobsWithNoticeboardColors, type NoticeboardColors } from "@/components/jobs/breakout/preview-jobs";
import { readBoardLocation } from "@/components/jobs/breakout/noticeboard-location";
import { postingType } from "@/components/jobs/breakout/noticeboard-postings";
import { DEFAULT_OFFICE_RADIO_TRACK } from "@/lib/office-radio";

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

async function loadPostingColors() {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || !process.env.NEXT_PUBLIC_SANITY_DATASET) return [];
  try {
    const { client } = await import("@/sanity/lib/client");
    const { NOTICEBOARD_COLORS_QUERY } = await import("@/sanity/queries/jobs-page");
    const colors = await client.fetch<NoticeboardColors | null>(NOTICEBOARD_COLORS_QUERY, {}, {
      token: process.env.SANITY_API_READ_TOKEN, stega: false, next: { revalidate: 60 }, signal: AbortSignal.timeout(2000),
    });
    return jobsWithNoticeboardColors(colors).map(({ key, panelColor, textColor }) => ({ key, panelColor, textColor }));
  } catch {
    // The local office and every role link can also be opened offline.
    return [];
  }
}

export const dynamic = "force-dynamic";

export default async function JobsBreakoutPreview({ params, searchParams }: PageProps) {
  const job = roleForPath(await params);
  const radioSource = process.env.NEXT_PUBLIC_OFFICE_RADIO_AUDIO_URL?.trim() || DEFAULT_OFFICE_RADIO_TRACK;
  const query = await searchParams;
  const get = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value) ?? null;
  };
  const stars = !job && get("view") === "stars";
  const jobs = BREAKOUT_JOBS;
  const initialLocation = readBoardLocation({ get }, jobs.map(postingType).filter(Boolean), job?.slug);
  return <>
    <link rel="preload" href="/images/jobs-breakout/office-reflections.hdr" as="fetch" crossOrigin="anonymous" />
    <JobsBreakout jobs={jobs} postingColors={stars ? undefined : loadPostingColors()} radioSource={radioSource} initialLocation={initialLocation}
      presentation={stars ? "stars" : "noticeboard"} />
  </>;
}
