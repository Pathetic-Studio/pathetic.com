"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { formActionButton } from "@/components/ui/button-variants";
import { XButton } from "@/components/ui/close-button";
import TitleText from "@/components/ui/title-text";
import { JOB_APPLICATION_LIMITS, JOB_PORTFOLIO_ACCEPT, JOB_PORTFOLIO_MAX_BYTES } from "@/lib/job-application-fields";
import type { JobsSceneJob } from "./jobs-office-scene";
import styles from "./job-application.module.css";

const fileHint = "PDF, DOC, DOCX, JPG or PNG, up to 3 MB.";
const fileExtensions = JOB_PORTFOLIO_ACCEPT.split(",");
const actionClass = formActionButton(styles.action);

function portfolioError(file?: File) {
  if (!file) return "";
  if (file.size === 0) return "This file is empty. Choose another file.";
  if (file.size > JOB_PORTFOLIO_MAX_BYTES) return "Choose a file up to 3 MB.";
  if (!fileExtensions.some(extension => file.name.toLowerCase().endsWith(extension))) return fileHint;
  return "";
}

export function JobApplication({ job, triggerClass }: { job: JobsSceneJob; triggerClass: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const portfolio = useRef<HTMLInputElement>(null);
  const [hasPortfolio, setHasPortfolio] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const id = useId();

  useEffect(() => {
    if (status === "sent" && dialog.current?.open) confirmation.current?.focus();
  }, [status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || status === "sent") return;
    const form = event.currentTarget;
    const linkInput = form.elements.namedItem("link") as HTMLInputElement;
    const portfolioInput = form.elements.namedItem("portfolio") as HTMLInputElement;
    const link = linkInput.value.trim();
    const file = portfolioInput.files?.[0];
    const data = new FormData(form);
    if (!link && !file) {
      linkInput.setCustomValidity("Add a link or upload your portfolio or CV.");
      linkInput.reportValidity();
      return;
    }
    if (link) {
      try {
        const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(link) ? link : "https://" + link);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
        data.set("link", url.href);
      } catch {
        linkInput.setCustomValidity("Enter a website link, such as https://example.com.");
        linkInput.reportValidity();
        return;
      }
    }
    if (!file) data.delete("portfolio");
    data.set("job", job.slug);

    submitting.current = true;
    setError("");
    setStatus("sending");
    try {
      const response = await fetch("/api/jobs/apply", { method: "POST", body: data });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || "Your application couldn’t be sent. Please try again.");
      }
      form.reset();
      setStatus("sent");
    } catch (reason) {
      setError(reason instanceof TypeError ? "Check your connection and try again." :
        reason instanceof Error ? reason.message : "Your application couldn’t be sent. Please try again.");
      setStatus("idle");
    } finally {
      submitting.current = false;
    }
  }

  return <>
    <button className={triggerClass} type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      Apply for this role
    </button>
    <dialog ref={dialog} data-job-application className={styles.dialog} aria-labelledby={`${id}-label ${id}-title`}
      style={{ "--application-paper": job.panelColor ?? "#fff", "--application-ink": job.textColor ?? "#171814" } as CSSProperties}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
      onCancel={event => event.stopPropagation()}>
      <XButton aria-label="Close application" className={styles.close} onClick={() => dialog.current?.close()} />
      <header className={styles.header}>
        <p id={id + "-label"}>Application for</p>
        <TitleText id={id + "-title"} as="h2" size="display-compact" variant="stretched" align="left">{job.title}</TitleText>
      </header>
      {status === "sent" ? <div className={styles.confirmation}>
        <p role="status" ref={confirmation} tabIndex={-1}>Thanks for applying. Your application has been sent.</p>
        <button type="button" className={actionClass} onClick={() => dialog.current?.close()}>Done</button>
      </div> : <form onSubmit={submit} aria-busy={status === "sending"}>
        <fieldset className={styles.fields} disabled={status === "sending"}>
          <div className={styles.identity}>
            <label>Name<input name="name" autoComplete="name" required maxLength={JOB_APPLICATION_LIMITS.name} /></label>
            <label>Email<input name="email" type="email" autoComplete="email" required maxLength={JOB_APPLICATION_LIMITS.email} /></label>
          </div>
          <fieldset className={styles.portfolio}>
            <legend>Include a link or a file</legend>
            <label>LinkedIn, social or portfolio link
              <input name="link" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false}
                maxLength={JOB_APPLICATION_LIMITS.link} onInput={event => event.currentTarget.setCustomValidity("")} />
            </label>
            <label>Portfolio or CV upload (optional)
              <input ref={portfolio} name="portfolio" type="file" accept={JOB_PORTFOLIO_ACCEPT} aria-describedby={id + "-file-hint"}
                onChange={event => {
                  const input = event.currentTarget;
                  setHasPortfolio(Boolean(input.files?.length));
                  const link = input.form?.elements.namedItem("link") as HTMLInputElement | null;
                  link?.setCustomValidity("");
                  input.setCustomValidity(portfolioError(input.files?.[0]));
                  if (!input.validity.valid) input.reportValidity();
                }} />
            </label>
            <div className={styles.fileDetails}>
              <p id={id + "-file-hint"}>{fileHint}</p>
              {hasPortfolio && <button type="button" onClick={() => {
                if (!portfolio.current) return;
                portfolio.current.value = "";
                portfolio.current.setCustomValidity("");
                portfolio.current.focus();
                setHasPortfolio(false);
              }}>Remove file</button>}
            </div>
          </fieldset>
          <label>Give us five reasons why you’re the right person for this role.
            <textarea name="reasons" rows={5} required maxLength={JOB_APPLICATION_LIMITS.reasons} />
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className={actionClass}>
            {status === "sending" ? "Sending…" : "Send application"}
          </button>
        </fieldset>
      </form>}
    </dialog>
  </>;
}
