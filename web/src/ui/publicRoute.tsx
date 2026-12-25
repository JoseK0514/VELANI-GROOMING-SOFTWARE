import type { Metadata } from "next";
import { headers } from "next/headers";
import { languageAsked, type PublicPageName, publicText } from "@/core/publicPages";
import { PublicPage } from "./publicPage";

interface Props {
  searchParams: Promise<{ lang?: string | string[] }>;
}

const languageOf = async ({ searchParams }: Props) => languageAsked((await searchParams).lang, (await headers()).get("accept-language"));

/** What an address outside the app serves: one page of text, in the language it asks for or the browser's. */
export const publicRoute = (page: PublicPageName) => ({
  async Page(props: Props) {
    return <PublicPage page={page} language={await languageOf(props)} />;
  },
  async generateMetadata(props: Props): Promise<Metadata> {
    const { title, about } = publicText[page][await languageOf(props)];
    return { title: `${title} - PomBop`, description: about, robots: { index: true, follow: true } };
  },
});
