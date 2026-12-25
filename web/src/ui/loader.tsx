"use client";

import dynamic from "next/dynamic";
import { Starting } from "./entry";

/**
 * The app runs in the browser only: who is signed in, the language and the
 * salon's day are all things the browser knows and the first page does not.
 * Until it runs, the page shows the paw.
 */
const App = dynamic(() => import("./app"), { ssr: false, loading: () => <Starting /> });

export function AppLoader() {
  return <App />;
}
