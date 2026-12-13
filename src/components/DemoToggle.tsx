/**
 * Header switch for demo mode (see lib/demo.ts). Amber while on, so you never forget
 * it is on, and never think you're looking at a real client while it is.
 */
import { connection } from "next/server";
import { isDemo } from "@/lib/demo";
import { toggleDemoAction } from "@/app/actions";

export async function DemoToggle() {
  await connection();
  const on = await isDemo();
  return (
    <form action={toggleDemoAction}>
      <button
        title={on ? "Names and creatives are hidden. Click to show real data." : "Hide client names and creatives for a pitch"}
        className={on ? "rounded-full bg-warn/20 px-2.5 py-0.5 font-medium text-warn" : "text-muted hover:text-foreground"}
      >
        {on ? "Demo mode on" : "Demo mode"}
      </button>
    </form>
  );
}
