"use client";

import { type PublicPageName, publicPages } from "@/core/publicPages";
import { currentLanguage, t } from "@/core/words";
import { Arrow } from "./icons";
import { GroupTitle, NewTab } from "./parts";

const title = (page: PublicPageName): string => {
  switch (page) {
    case "help":
      return t("Help");
    case "privacy":
      return t("Privacy");
    case "terms":
      return t("Terms");
  }
};

/** They open beside the app, so nothing that was typed here is lost. */
const beside = (page: PublicPageName) => ({ href: `/${page}?lang=${currentLanguage()}`, target: "_blank", rel: "noopener" });

/** Under the sign-in form. */
export function PublicLinks() {
  return (
    <nav className="public-links" aria-label={t("About PomBop")}>
      {publicPages.map((page) => (
        <a key={page} className="link" {...beside(page)}>
          {title(page)}
          <NewTab />
        </a>
      ))}
    </nav>
  );
}

/** At the end of More. */
export function PublicRows() {
  return (
    <section className="group">
      <GroupTitle title={t("About PomBop")} />
      <ul className="card setup-links">
        {publicPages.map((page) => (
          <li key={page}>
            <a className="row" {...beside(page)}>
              <span className="row-main">
                <strong>{title(page)}</strong>
                <NewTab />
              </span>
              <Arrow />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
