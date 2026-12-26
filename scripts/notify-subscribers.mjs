/**
 * Email Buttondown subscribers when something new goes live in SECTIONS.
 *
 *   node scripts/notify-subscribers.mjs            show what would be sent
 *   node scripts/notify-subscribers.mjs --send     send it (needs BUTTONDOWN_API_KEY)
 *
 * A post is new when it is not a draft, is not in already-published.json, and no
 * Buttondown email (draft or sent) already links to it. Edits to old posts never send.
 * To publish one without an email, add it to already-published.json.
 * Files without a status count as published, as they do on the site.
 */
import { readdirSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { pathToFileURL } from "node:url";

const SITE = "https://jdranpariya.com";
const API = "https://api.buttondown.com/v1/emails";
const MAX_PER_RUN = 3;
const SECTIONS = ["writings", "notes", "library", "odysseys"];

// Published before subscriber emails were set up.
export const ALREADY_PUBLISHED = new Set(
  JSON.parse(readFileSync(new URL("./already-published.json", import.meta.url), "utf8"))
);

export function isPublished(source) {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
  return Boolean(frontmatter) && !/^status:\s*["']?draft\b/m.test(frontmatter);
}

// "src/odysseys/a/b.md" is served at /odysseys/a/b/, so the path is the address.
export function publishedPosts(root) {
  return SECTIONS.flatMap((section) =>
    readdirSync(`${root}/${section}`, { recursive: true })
      .map((file) => `${section}/${file.split(sep).join("/")}`)
      .filter((file) => file.endsWith(".md"))
      .filter((file) => isPublished(readFileSync(`${root}/${file}`, "utf8")))
      .map((file) => file.replace(/(\/index)?\.md$/, ""))
  );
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

export async function notify({ posts, send, key, fetch, wait, log = console.log }) {
  if (send && !key) throw new Error("BUTTONDOWN_API_KEY is not set.");
  const candidates = posts.filter((post) => !ALREADY_PUBLISHED.has(post));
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
    pending = candidates.filter((post) => !known(`${SITE}/${post}/`));
  }
  if (!candidates.length) return (log("Nothing new to email."), []);
  if (!pending.length) return (log("Every new post was already emailed."), []);
  if (pending.length > MAX_PER_RUN)
    throw new Error(`${pending.length} new posts at once, refusing: ${pending.join(", ")}`);

  const sent = [];
  for (const post of pending) {
    const url = `${SITE}/${post}/`;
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
        throw new Error(`Buttondown rejected ${post}: ${response.status} ${await response.text()}`);
    }
    log(`${send ? "Sent" : "Would send"}: ${email.subject}\n${email.body}`);
    sent.push(post);
  }
  return sent;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await notify({
    posts: publishedPosts("src"),
    send: process.argv.includes("--send"),
    key: process.env.BUTTONDOWN_API_KEY,
    fetch,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
}
