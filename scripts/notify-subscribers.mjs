/**
 * Email Buttondown subscribers when a new writing goes live.
 *
 *   node scripts/notify-subscribers.mjs            show what would be sent
 *   node scripts/notify-subscribers.mjs --send     send it (needs BUTTONDOWN_API_KEY)
 *
 * A writing is new when it is published, is not in ALREADY_PUBLISHED, and no
 * Buttondown email (draft or sent) already links to it. Edits to old posts never send.
 * To publish a writing without an email, add its slug to ALREADY_PUBLISHED.
 */
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SITE = "https://jdranpariya.com";
const API = "https://api.buttondown.com/v1/emails";
const MAX_PER_RUN = 3;

// Published before subscriber emails were set up.
export const ALREADY_PUBLISHED = new Set([
  "building-different-box-of-tools",
  "dont-be-the-drunken-sailor",
  "educational-reforms-we-need",
  "everything-worked-that-was-the-problem",
  "how-not-to-fool-yourself",
  "icra-2026",
  "it-was-right-there",
  "neuro-ai",
  "nothing-left-to-say",
  "physical-ai-primer-intro",
  "the-idol-of-the-oracle",
]);

export function isPublished(source) {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
  return Boolean(frontmatter) && !/^status:\s*["']?draft\b/m.test(frontmatter);
}

export function publishedSlugs(dir) {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md") && isPublished(readFileSync(`${dir}/${file}`, "utf8")))
    .map((file) => file.slice(0, -3));
}

const decode = (text) =>
  text
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export function emailFromPage(html, url) {
  const meta = (name) => {
    const value = html.match(new RegExp(`<meta property="?og:${name}"? content="([^"]*)"`))?.[1];
    if (!value) throw new Error(`No og:${name} on ${url}`);
    return decode(value);
  };
  const description = meta("description");
  return {
    subject: meta("title"),
    body: `${description}\n\n[Read it on the site](${url})`,
    description,
    canonical_url: url,
    status: "about_to_send",
  };
}

export async function notify({ slugs, send, key, fetch, wait, log = console.log }) {
  if (send && !key) throw new Error("BUTTONDOWN_API_KEY is not set.");
  const candidates = slugs.filter((slug) => !ALREADY_PUBLISHED.has(slug));
  const headers = { Authorization: `Token ${key}`, "Content-Type": "application/json" };
  let pending = candidates;
  if (key) {
    // Runs even with nothing new, so a bad key fails now and not on publishing day.
    // If this lookup fails, stop: sending without it could email people twice.
    const emails = [];
    for (let next = API; next;) {
      const response = await fetch(next, { headers });
      if (!response.ok) throw new Error(`Buttondown lookup failed: ${response.status}`);
      const page = await response.json();
      emails.push(...page.results);
      next = page.next;
    }
    log("Buttondown accepted the key.");
    const known = (url) =>
      emails.some((email) => email.canonical_url === url || email.body?.includes(url));
    pending = candidates.filter((slug) => !known(`${SITE}/writings/${slug}/`));
  }
  if (!candidates.length) return (log("No new writings."), []);
  if (!pending.length) return (log("Every new writing was already emailed."), []);
  if (pending.length > MAX_PER_RUN)
    throw new Error(`${pending.length} new writings at once, refusing: ${pending.join(", ")}`);

  const sent = [];
  for (const slug of pending) {
    const url = `${SITE}/writings/${slug}/`;
    let page = await fetch(url);
    for (let tries = 0; !page.ok && send && tries < 12; tries++) {
      await wait(10_000);
      page = await fetch(url);
    }
    if (!page.ok) throw new Error(`${url} is not live (${page.status})`);
    const email = emailFromPage(await page.text(), url);
    if (send) {
      const response = await fetch(API, {
        method: "POST",
        headers: { ...headers, "X-Buttondown-Live-Dangerously": "true" },
        body: JSON.stringify(email),
      });
      if (!response.ok)
        throw new Error(`Buttondown rejected ${slug}: ${response.status} ${await response.text()}`);
    }
    log(`${send ? "Sent" : "Would send"}: ${email.subject}\n${email.body}`);
    sent.push(slug);
  }
  return sent;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await notify({
    slugs: publishedSlugs("src/writings"),
    send: process.argv.includes("--send"),
    key: process.env.BUTTONDOWN_API_KEY,
    fetch,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
}
