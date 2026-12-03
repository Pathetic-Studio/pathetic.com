import type { ReactNode } from "react";
import Header from "@/components/header";
import { HeaderVisualThemeProvider } from "@/components/header/visual-theme";
import { ContactModalProvider } from "@/components/contact/contact-modal-context";
import ContactModal from "@/components/contact/contact-modal";
import NewsletterModal from "@/components/newsletter/newsletter-modal";
import TransitionShell from "@/components/layout/transition-shell";
import { BOARD_PATH } from "@/components/jobs/breakout/noticeboard-location";

/** The regular site navigation, without adding a scrolling wrapper to the scene. */
export default function JobsBreakoutLayout({ children }: { children: ReactNode }) {
  return (
    <HeaderVisualThemeProvider>
      <ContactModalProvider>
        <Header />
        <ContactModal />
        <NewsletterModal />
        <main>
          <TransitionShell historyScope={BOARD_PATH}>
            <div id="page-content-root">{children}</div>
          </TransitionShell>
        </main>
      </ContactModalProvider>
    </HeaderVisualThemeProvider>
  );
}
