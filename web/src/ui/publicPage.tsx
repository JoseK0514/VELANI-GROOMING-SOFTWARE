import Link from "next/link";
import { helpEmail, type Part, pageWords, type PublicPageName, publicPages, publicText } from "@/core/publicPages";
import type { Language } from "@/core/words";
import { Wordmark } from "./brand";
import { AttentionIcon } from "./icons";

const address = (page: PublicPageName, language: Language, section?: string) => `/${page}?lang=${language}${section ? `#${section}` : ""}`;

/** Help, privacy or terms, for anyone, in the language of its address. It needs no script to be read. */
export function PublicPage({ page, language }: { page: PublicPageName; language: Language }) {
  const text = publicText[page][language];
  const words = pageWords[language];
  const other = language === "es" ? "en" : "es";
  return (
    <main className="public branded" lang={language}>
      <div className="public-column">
        <header className="public-top">
          <Link href="/" aria-label={words.open}>
            <Wordmark />
          </Link>
          <Link className="link" href={address(page, other)} lang={other} hrefLang={other}>
            {words.other}
          </Link>
        </header>
        <div className="entry-head">
          <h1>{text.title}</h1>
          <p>{text.about}</p>
        </div>
        {page === "help" ? null : (
          <p className="card public-draft">
            <AttentionIcon />
            <strong>{words.draft}</strong>
          </p>
        )}
        {text.sections.map((section) => (
          <section key={section.title} id={section.id}>
            <h2>{section.title}</h2>
            {section.parts.map((part) => (
              <TextPart key={JSON.stringify(part)} part={part} language={language} />
            ))}
          </section>
        ))}
        <section>
          <h2>{words.contact}</h2>
          <p>
            {words.write}{" "}
            <a className="public-mail" href={`mailto:${helpEmail}`}>
              {helpEmail}
            </a>
          </p>
        </section>
        <nav className="public-foot" aria-label={words.pages}>
          {publicPages
            .filter((one) => one !== page)
            .map((one) => (
              <Link key={one} className="link" href={address(one, language)}>
                {publicText[one][language].title}
              </Link>
            ))}
          <Link className="link" href="/">
            {words.open}
          </Link>
        </nav>
      </div>
    </main>
  );
}

function TextPart({ part, language }: { part: Part; language: Language }) {
  if (typeof part === "string") return <p>{part}</p>;
  if ("see" in part) {
    return (
      <p>
        <Link className="public-mail" href={address(part.page, language, part.section)}>
          {part.see}
        </Link>
      </p>
    );
  }
  if ("steps" in part) {
    return (
      <ol>
        {part.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    );
  }
  return (
    <ul>
      {part.points.map((point) => (
        <li key={point}>{point}</li>
      ))}
    </ul>
  );
}
