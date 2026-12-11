import type { JobsSceneJob } from "../jobs-office-scene";
import type { PortableTextBlock } from "@portabletext/react";

function block(style: "normal" | "h3" | "h4" | "divider", ...parts: (string | { mark: "em" | "strong"; text: string })[]): PortableTextBlock {
  return {
    _type: "block", style,
    children: parts.map(part => typeof part === "string"
      ? { _type: "span", text: part }
      : { _type: "span", text: part.text, marks: [part.mark] }),
  };
}

function bullets(...items: string[]): PortableTextBlock[] {
  return items.map(text => ({ ...block("normal", text), listItem: "bullet", level: 1 }));
}

const producerIntro = "We're hiring a creative producer to own the concepting and making of the work, bringing it all to life - casting the right talent, locking locations, briefing devs, and running edits and feedback loops so what we produce is even better than what we pitched. World class creative work.";
const accountIntro = "We're hiring an account director to be the partner our brands rely on - owning client relationships, growing accounts, and making sure the work we ship is creatively and strategically world class.";

const studioIntro = block("normal",
  { mark: "strong", text: "PATHETIC is a creative studio that builds brands with entertainment, creativity, and technology." },
  " We make comedy series, creator campaigns, apps, and stunts for tech brands like Deel, Square, Cash App, Ramp, and DoorDash.",
);
const studioTeam = block("normal", "We're a small NYC team that makes work seen by millions, and we take our unserious work very seriously.");

// Openings on the unlisted noticeboard are managed independently of the public Jobs page.
export const BREAKOUT_JOBS: JobsSceneJob[] = [
  {
    key: "creative-producer",
    slug: "creative-producer",
    title: "Creative Producer",
    source: "pathetic",
    jobType: "Production",
    location: "NYC",
    employmentType: "Full Time",
    panelColor: "#a1fe6e",
    textColor: "#414141",
    starColor: "yellow",
    summary: producerIntro,
    description: [
      studioIntro,
      block("normal", "PATHETIC started as a meme page, grew into a community of creatives, and we launched our brand studio in 2025. The page reaches 50m+ people a month with 290k followers - giving us cultural intel and a direct line to the best creatives on the internet."),
      block("normal", "Advertising is broken: glossy, aspirational and nothing like real life. We do the opposite: real, shared human experience turned into entertainment and amplified with next-gen media and creators."),
      studioTeam,
      block("normal", producerIntro),
      block("divider"),
      block("h3", "What you'll do"),
      ...bullets(
        "Plan and manage productions end to end: building timelines, budgets, schedules, call sheets, shot lists, and post - managing editors, review cycles, and final delivery so finished content ships on time",
        "Build and grow our talent and vendor network - nurturing relationships with creators, crew, agents, and managers so PATHETIC is the studio people want to work with",
        "Build and own how the studio runs: the trackers, templates, and folder/process systems that keep productions moving - and hold a fast, creative team accountable to them",
        "Source and coordinate crew, talent, and creators across our global network",
        "Run creator campaigns end to end: briefing, deliverable tracking, usage rights, and payments across multiple creators at once",
        "Negotiate rates and contracts with vendors, creators, and production partners",
        "Manage production budgets and flag issues before they become problems",
        "Contribute to creative development and shape concepts alongside the founding team",
        "Coordinate with clients on deliverables, approvals, and feedback",
        "Support studio projects including apparel drops, events, and original IP",
      ),
      block("h3", "What you need"),
      ...bullets(
        "2-4 years producing creative content or campaigns across video, social, or experiential",
        "Strong organizational instincts - you build systems and hold stakeholders accountable for delivery, ensuring campaigns are delivered on time",
        "Comfortable on set, on client calls and leading small execution teams",
        "An opinion on what excellent looks like and what great creative work feels like",
        "Fluent in social media, creator culture, and how content gets distributed",
        "Self-directed, self-motivated and highly autonomous",
        "Based in NYC and able to work from our office in Williamsburg",
      ),
      block("h3", "What you’ll get"),
      ...bullets(
        "Full-time employee from day one, with a 90-day review period",
        "Comprehensive medical, dental, and vision coverage",
        "PTO + holidays",
        "Access to our co-working space in Williamsburg",
        "Exclusive (and free) early access to PATHETIC apparel drops, naturally",
        "Ability to shape your role, the direction of our creative studio, and our creative output",
        "Access to the biggest brands, most creative creators, and wildest campaigns in the world",
        "Memes",
      ),
    ],
  },
  {
    key: "account-manager",
    slug: "account-manager",
    title: "Account Director",
    source: "pathetic",
    jobType: "Account Management",
    location: "NYC",
    employmentType: "Full Time",
    panelColor: "#ffe1c5",
    textColor: "#25251c",
    starColor: "orange",
    summary: accountIntro,
    description: [
      studioIntro,
      block("normal", "PATHETIC started as a meme page, grew into a community of creatives, and we launched our brand studio in 2025. The page reaches 50m+ people a month with 290k followers — giving us cultural intel and a direct line to the best creatives on the internet."),
      block("normal", "Advertising is broken: glossy, aspirational, and nothing like real life. We do the opposite: real, shared human experience turned into entertainment and amplified with next-gen media and creators."),
      studioTeam,
      block("normal", accountIntro),
      block("divider"),
      block("h3", "What you'll do"),
      ...bullets(
        "Own client relationships end to end - be the main point of contact, build genuine trust, and become the partner brands come to first",
        "Grow accounts - spot opportunities to expand scope, upsell new work, and unlock bigger, bolder ideas with the clients we already have",
        "Bring a strategic point of view - shape briefs, pressure-test concepts, and have a real opinion on what great creative and strategy look like",
        "Coordinate teams internally and externally - keep producers, creatives, creators, and client stakeholders aligned and moving across projects",
        "Own delivery and quality - keep projects on scope, on time, and on brand; flag risks before they become problems",
        "Lead client communication - calls, updates, approvals, feedback, and reporting that keep clients confident and looped in",
        "Stay fluent in culture and social - bring trends, platform shifts, and creator intel into every client conversation",
        "Contribute to new business - help shape scopes, proposals, and pitches that win the right work",
      ),
      block("h3", "What you need"),
      ...bullets(
        "3-5 years in account management, client services, brand strategy, or a related role across video, social, or experiential marketing - agency, studio, or creator-led",
        "A track record of growing accounts and earning client trust, as well as managing deliverables",
        "Strong strategic instincts - you can think above the brief and connect the work to what the client actually needs",
        "An opinion on what excellent looks like and what great creative and strategic work feels like",
        "Fluent in social media, creator culture, and how content gets distributed",
        "A sharp communicator and organizer - calm under pressure, keeps teams accountable, and moves work forward without being chased",
        "Comfortable on client calls and leading the room",
        "Self-directed, self-motivated, and highly autonomous",
        "NYC Based Preferred, remote available for the right candidate.",
      ),
      block("h3", "What you’ll get"),
      ...bullets(
        "Full-time employee, with a 90-day review period",
        "Comprehensive medical, dental, and vision coverage",
        "PTO + holidays",
        "Access to our co-working space in Williamsburg",
        "Exclusive (and free) early access to PATHETIC apparel drops, naturally",
        "Ability to shape your role, the direction of our creative studio, and our creative output",
        "Access to the biggest brands, most creative creators, and wildest campaigns in the world",
        "Memes, of course",
      ),
      block("h3", "Salary range"),
      ...bullets(
        "$85k - $125k depending on experience",
        "2.5% commission on any campaign GP you bring in or upsell",
      ),
    ],
  },
];

// Sanity object field names cannot contain hyphens. Keep each palette tied to the stable role slug.
export const paletteField = (slug: string) => slug.replace(/-/g, "_");

export type NoticeboardColors = Record<string, { panelColor?: { hex?: string }; textColor?: { hex?: string } } | undefined>;

export function jobsWithNoticeboardColors(colors?: NoticeboardColors | null) {
  if (!colors) return BREAKOUT_JOBS;
  return BREAKOUT_JOBS.map(job => {
    const palette = colors[paletteField(job.slug)];
    return { ...job, panelColor: palette?.panelColor?.hex || job.panelColor, textColor: palette?.textColor?.hex || job.textColor };
  });
}
