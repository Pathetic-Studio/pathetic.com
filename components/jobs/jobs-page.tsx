import { JobsOfficeScene } from "./jobs-office-scene";
import type { JobsPageData } from "@/sanity/lib/fetch-jobs-page";
import { OPEN_JOBS } from "./jobs-data";

export default function JobsPage({ data: _data }: { data: JobsPageData }) {
  return (
    <div data-fullscreen-page="jobs" className="h-[100dvh] overflow-hidden bg-black">
      <JobsOfficeScene jobs={OPEN_JOBS} />
    </div>
  );
}
