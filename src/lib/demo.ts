/**
 * Demo mode: show Traction to a prospect without revealing who the real clients are.
 *
 * While the tr_demo cookie is on, the dashboard replaces client, ad account, campaign,
 * ad set, ad and launch plan names with neutral labels and hides creative thumbnails
 * and preview links (they show the brand). Numbers stay real so the reports look and
 * behave exactly as they will for the prospect.
 *
 * Only the signed-in dashboard is masked. The public API never reads this cookie,
 * so Traction Launch and Claude always get real data.
 */

import "server-only";
import { cookies } from "next/headers";

export const DEMO_COOKIE = "tr_demo";

export async function isDemo() {
  return (await cookies()).get(DEMO_COOKIE)?.value === "1";
}

/** Short stable code from an id, so the same client keeps the same label everywhere. */
const code = (id: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36).toUpperCase().slice(0, 4).padStart(4, "0");
};

export const demoName = {
  client: (id: string) => `Demo client ${code(id)}`,
  account: (id: string) => `Ad account ${code(id)}`,
  campaign: (id: string) => `Campaign ${code(id)}`,
  adset: (id: string) => `Ad set ${code(id)}`,
  ad: (id: string) => `Ad ${code(id)}`,
  launch: (id: string) => `Launch plan ${code(id)}`,
  brief: (id: string) => `Creative brief ${code(id)}`,
};
