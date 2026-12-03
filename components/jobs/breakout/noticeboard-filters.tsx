import { useId } from "react";
import { allPostings, type PostingFilters } from "./noticeboard-postings";
import styles from "./jobs-breakout.module.css";

const employers = [
  { value: null, label: "All" }, { value: "pathetic", label: "Pathetic" }, { value: "partner", label: "Partners" },
] as const;

export function NoticeboardFilters({ filters, teams, count, onChange }: {
  filters: PostingFilters; teams: string[]; count: number; onChange(value: PostingFilters): void;
}) {
  const id = useId();
  return <div className={styles.filterFields}>
    <fieldset>
      <legend>Employer</legend>
      <div className={styles.sourceOptions}>
        {employers.map(({ value, label }) => <label key={label}>
          <input type="radio" name={id} value={value ?? ""} checked={filters.source === value}
            onChange={() => onChange({ ...filters, source: value })} />
          <span>{label}</span>
        </label>)}
      </div>
    </fieldset>
    <label className={styles.filterField}>Job type
      <select value={filters.team ?? ""} onChange={event => onChange({ ...filters, team: event.target.value || null })}>
        <option value="">All types</option>
        {teams.map(team => <option key={team} value={team}>{team}</option>)}
      </select>
    </label>
    <input type="search" aria-label="Search job titles or types" placeholder="Search job titles or types" value={filters.query}
      onChange={event => onChange({ ...filters, query: event.target.value })} />
    <div className={styles.filterSummary}>
      <span role="status">{count} {count === 1 ? "role" : "roles"}</span>
      <button type="button" disabled={!filters.source && !filters.team && !filters.query}
        onClick={() => onChange(allPostings)}>Clear filters</button>
    </div>
  </div>;
}
