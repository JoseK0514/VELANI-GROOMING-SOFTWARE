import { notFound } from "next/navigation";
import { SceneLoader } from "@/scenes/loader";

/**
 * One screen in one state, from made-up data. Only a server started with
 * SCENES=1 serves these: the pictures and the reviews use them, the real app
 * does not.
 */
export default async function Page({ params, searchParams }: { params: Promise<{ name: string }>; searchParams: Promise<{ lang?: string }> }) {
  if (process.env.SCENES !== "1") notFound();
  const { name } = await params;
  const { lang } = await searchParams;
  return <SceneLoader name={name} language={lang === "es" ? "es" : "en"} />;
}
