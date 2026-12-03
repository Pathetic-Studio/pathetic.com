import type { JobsSceneJob } from "./jobs-office-scene";

// Shared vacancy data; no changes to the live Sanity dataset.
export const OPEN_JOBS: JobsSceneJob[] = [
  {
    key: "project-manager-nyc",
    slug: "project-manager",
    title: "Project Manager",
    panelColor: "#291e29",
    textColor: "#f2d9ff",
    source: "pathetic",
    starColor: "yellow",
    team: "Production",
    location: "NYC · 3+ days in person",
    employmentType: "Full time",
    summary: [
      "Our work is unserious. Our timelines aren’t.",
      "Turn ambitious ideas into comedy series, microsites, IRL stunts and whatever the group chat dreams up next. You’ll own production, budgets and the beautiful chaos from first brief to final delivery.",
      "Bring 5+ years of experience, a sharp creative opinion and your best ‘I am the one who knocks’ energy.",
      "$85k–$105k + new-business commission, medical/dental/vision, PTO, a Williamsburg workspace and free PATHETIC drops. Memes, obviously.",
    ].join("\n\n"),
    applyUrl: "https://www.linkedin.com/company/pathetic/jobs/",
    applyLabel: "See the role on LinkedIn",
  },
];
