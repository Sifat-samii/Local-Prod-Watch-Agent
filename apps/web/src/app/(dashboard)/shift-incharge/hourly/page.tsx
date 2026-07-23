import { redirect } from "next/navigation";

/** Legacy bookmark: Performance moved off the hourly route. */
export default function LegacyHourlyRedirect() {
  redirect("/shift-incharge/performance");
}
