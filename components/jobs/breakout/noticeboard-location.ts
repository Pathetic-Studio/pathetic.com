import { allPostings, type PostingFilters } from "./noticeboard-postings";

export type BoardView = "office" | "jobs" | "board";
export type BoardLocation = { view: BoardView; filters: PostingFilters; slug?: string };
export const BOARD_PATH = "/jobs-breakout";
export const STOP_AT_FIELD_BEFORE_BOARD = false;

/** An empty slug identifies the room/board. Other site routes belong to Next. */
export function boardPathSlug(pathname: string): string | undefined {
  const path = pathname.replace(/\/$/, "");
  if (path === BOARD_PATH) return "";
  if (!path.startsWith(BOARD_PATH + "/")) return undefined;
  const slug = path.slice(BOARD_PATH.length + 1);
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : undefined;
}

export function readBoardLocation(params: Pick<URLSearchParams, "get">, teams: readonly string[], slug?: string): BoardLocation {
  const employer = params.get("source")?.toLowerCase();
  const source = employer === "pathetic" ? "pathetic" : employer === "partner" || employer === "partners" ? "partner" : null;
  const type = params.get("type")?.trim().toLowerCase();
  const team = teams.find(item => item.toLowerCase() === type) ?? null;
  const query = params.get("q") ?? "";
  const view = params.get("view");
  if (slug) return { view: "board", filters: { source, team, query }, slug };
  if (view === "jobs") return { view: STOP_AT_FIELD_BEFORE_BOARD ? "jobs" : "board", filters: { source, team, query } };
  if (view === "board" || source || team || query.trim()) return { view: "board", filters: { source, team, query } };
  return { view: "office", filters: allPostings };
}

export function boardLocationUrl(current: URL, { view, filters, slug }: BoardLocation) {
  const url = new URL(current);
  url.pathname = slug ? BOARD_PATH + "/" + encodeURIComponent(slug) : BOARD_PATH;
  const values = {
    view: view === "office" || slug ? null : view,
    source: filters.source,
    type: filters.team?.toLowerCase(),
    q: filters.query,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value && view !== "office") url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url;
}
