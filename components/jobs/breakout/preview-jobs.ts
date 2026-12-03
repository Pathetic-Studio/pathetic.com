import { OPEN_JOBS } from "../jobs-data";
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

const marketingIntro = "We're looking for a Brand Marketing Manager who can turn bold ideas into campaigns people actually talk about.";
const producerIntro = "We're hiring a creative producer to own the concepting and making of the work, bringing it all to life - casting the right talent, locking locations, briefing devs, and running edits and feedback loops so what we produce is even better than what we pitched. World class creative work.";

// Draft role descriptions belong only to the unlisted breakout experiment.
export const BREAKOUT_JOBS: JobsSceneJob[] = [
  ...OPEN_JOBS,
  {
    key: "preview-creative-strategist",
    slug: "creative-strategist",
    title: "Creative/Brand Marketing Manager",
    panelColor: "#fff227",
    textColor: "#171617",
    source: "pathetic",
    starColor: "magenta",
    jobType: "Creative",
    team: "Creative Experimentation",
    location: "Flexible (with travel as required)",
    summary: marketingIntro,
    description: [
      block("h3", "About the role"),
      block("normal", marketingIntro),
      block("normal", "This isn't a traditional brand marketing role focused on managing agencies or reviewing decks. It's a role for someone who wants to make the kind of work that ends up in group chats, on LinkedIn feeds, and in marketing newsletters."),
      block("normal", "You'll be creating viral social content, launching experiential activations, partnering with creators and talent, shipping creative gifting campaigns, producing physical stunts, and finding new ways to get millions of people talking about our brand."),
      block("normal", "Recent projects have included transforming an office in a ", { mark: "em", text: "Pimp My Ride" }, "-style makeover, launching creator-led social series with Brett Neustrom, building creative gifting campaigns customers couldn't wait to share, and bringing global partnerships to life through standout activations."),
      block("normal", "You'll have the budget, ownership and freedom to test ambitious ideas, move quickly, and experiment constantly. One week you might be filming with creators, the next producing an activation, launching a reactive campaign around a cultural moment, or bringing a crazy idea to life that nobody else would have greenlit."),
      block("normal", "If you're equally comfortable coming up with an idea on Monday, filming it on Tuesday, launching it on Wednesday and measuring the results by Friday, you'll fit right in."),
      block("h3", "What you'll do"),
      block("h4", "Brand Campaigns"),
      ...bullets(
        "Lead integrated brand campaigns from concept through execution.",
        "Develop creative ideas that generate earned media and social conversation.",
        "Work with internal creative teams and external agencies to bring campaigns to life.",
        "Ensure campaigns are measurable and deliver against awareness goals.",
      ),
      block("h4", "Social & Content"),
      ...bullets(
        "Develop and execute viral social-first campaigns across TikTok, Instagram, LinkedIn, YouTube and emerging platforms.",
        "Create reactive content around cultural moments and trending conversations.",
        "Produce short-form video content, working alongside creators and production partners.",
        "Build recurring social series that grow audience and engagement.",
        "Spot trends before everyone else and turn them into opportunities.",
      ),
      block("h4", "Experiential & Activations"),
      ...bullets(
        "Plan and execute memorable brand activations, events and stunts.",
        "Deliver experiences people want to attend, film and share.",
        "Manage logistics, production partners, budgets and timelines.",
        "Maximise the impact of sponsorships and partnerships through creative activations.",
      ),
      block("h4", "Creators & Partnerships"),
      ...bullets(
        "Build relationships with creators, influencers and talent.",
        "Identify the right creators for each campaign.",
        "Brief, negotiate and manage creator partnerships.",
        "Develop scalable ambassador and creator programmes.",
      ),
      block("h4", "Innovation"),
      ...bullets(
        "Constantly test new marketing ideas, formats and channels.",
        "Run rapid experiments and iterate based on results.",
        "Bring fresh creative thinking inspired by brands, creators and internet culture.",
        "Push the brand to do things competitors wouldn't.",
      ),
      block("h3", "What we're looking for"),
      ...bullets(
        "4–8+ years in brand marketing, social marketing, experiential marketing or creative campaigns.",
        "Proven experience creating campaigns that generated significant organic reach or earned media.",
        "Deep understanding of TikTok, Instagram, LinkedIn, YouTube and internet culture.",
        "Experience managing events, activations or experiential campaigns.",
        "Strong project management skills with the ability to run multiple campaigns simultaneously.",
        "Excellent copywriting and creative briefing skills.",
        "Comfortable working with creators, agencies and production partners.",
        "Data-driven with experience measuring campaign performance.",
      ),
      block("h3", "You'll thrive here if you are..."),
      ...bullets(
        "A self-starter who doesn't wait for permission.",
        "Highly creative and full of ideas.",
        "Obsessed with internet culture and emerging trends.",
        "Entrepreneurial—you spot opportunities and make things happen.",
        "Comfortable with ambiguity and fast-changing priorities.",
        "Resourceful—you can find a way, even with limited resources.",
        "Hands-on and willing to roll up your sleeves.",
        "Highly organised and able to execute at speed.",
        "Collaborative and low ego.",
        "Curious and always learning.",
        "Willing to take smart creative risks.",
      ),
      block("h3", "Success in your first year"),
      ...bullets(
        "Launch multiple campaigns that generate millions of organic impressions.",
        "Deliver standout experiential activations that earn media coverage.",
        "Build creator partnerships that significantly increase brand reach.",
        "Establish repeatable social content series with consistent engagement.",
        "Develop a pipeline of innovative campaign ideas that differentiate the brand.",
        "Contribute meaningfully to brand awareness, share of voice and earned media growth.",
      ),
    ],
  },
  {
    key: "preview-designer",
    slug: "designer",
    title: "Designer",
    panelColor: "#7ee4f8",
    textColor: "#271e26",
    source: "partner",
    starColor: "cyan",
    team: "Design",
    applyUrl: "https://google.com/",
    applyLabel: "Apply",
    summary: [
      "Good taste. Deeply unserious ideas.",
      "Give ambitious ideas a visual world of their own. You’ll build identities, campaign artwork, social formats and digital experiences, taking projects from the first rough sketch through to the files that actually go live.",
      "Bring a portfolio with a point of view, a love of typography and the range to move between polished and deliberately strange. You should care about the tiny details without losing sight of the joke.",
      "Work with our creative and production teams to make comedy series, microsites, merch and IRL stunts feel unmistakably themselves. Try things, share unfinished work and help turn the group chat’s next questionable idea into something great.",
    ].join("\n\n"),
  },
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
      block("normal",
        { mark: "strong", text: "PATHETIC is a creative studio that builds brands with entertainment, creativity, and technology." },
        " We make comedy series, creator campaigns, apps, and stunts for tech brands like Deel, Square, Cash App, Ramp, and DoorDash.",
      ),
      block("normal", "PATHETIC started as a meme page, grew into a community of creatives, and we launched our brand studio in 2025. The page reaches 50m+ people a month with 290k followers - giving us cultural intel and a direct line to the best creatives on the internet."),
      block("normal", "Advertising is broken: glossy, aspirational and nothing like real life. We do the opposite: real, shared human experience turned into entertainment and amplified with next-gen media and creators."),
      block("normal", "We're a small NYC team that makes work seen by millions, and we take our unserious work very seriously."),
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
        "Memes, of course",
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
