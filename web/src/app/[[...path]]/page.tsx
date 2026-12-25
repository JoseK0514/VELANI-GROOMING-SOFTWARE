import { AppLoader } from "@/ui/loader";

/** Every address of the app. The app reads the address itself, so one page serves them all. */
export default function Page() {
  return <AppLoader />;
}
