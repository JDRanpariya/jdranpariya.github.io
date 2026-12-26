import { expect, test } from "bun:test";
import { ALREADY_PUBLISHED, isPublished, notify, publishedPosts } from "./notify-subscribers.mjs";

const url = "https://jdranpariya.com/writings/new-one/";
const html =
  '<meta property="og:title" content="It&#39;s New"><meta property="og:description" content="A line.">';

function fake({ emails = [], lookup = 200, live = [200] } = {}) {
  const posts = [];
  const fetch = async (target, options = {}) => {
    if (options.method === "POST") {
      posts.push(JSON.parse(options.body));
      return new Response("{}", { status: 201 });
    }
    if (target.startsWith("https://api.buttondown.com")) {
      const last = target.includes("page=2");
      return Response.json(
        { results: last ? emails : [], next: last ? null : `${target}?page=2` },
        { status: lookup }
      );
    }
    return new Response(html, { status: live.length > 1 ? live.shift() : live[0] });
  };
  return { posts, options: { send: true, key: "k", fetch, wait: async () => {}, log() {} } };
}

test("drafts are not published", () => {
  expect(isPublished('---\nstatus: "draft"\n---\n')).toBe(false);
  expect(isPublished("---\nstatus: draft\n---\n")).toBe(false);
  expect(isPublished('---\nstatus: "published"\n---\nstatus: draft')).toBe(true);
});

test("sends a new writing once it is live", async () => {
  const { posts: sent, options } = fake({ live: [404, 200] });
  expect(await notify({ posts: ["writings/new-one"], ...options })).toEqual(["writings/new-one"]);
  expect(sent).toEqual([
    {
      subject: "It's New",
      body: `A line.\n\n[Read it on the site](${url})`,
      description: "A line.",
      canonical_url: url,
      status: "about_to_send",
    },
  ]);
});

test("never sends for older or already emailed writings", async () => {
  const { posts: sent, options } = fake({ emails: [{ canonical_url: "", body: `x ${url}` }] });
  await notify({ posts: [...ALREADY_PUBLISHED, "writings/new-one"], ...options });
  expect(sent).toEqual([]);
});

test("stops without sending when anything is off", async () => {
  for (const [setup, change] of [
    [{ lookup: 500 }, {}],
    [{ live: [404] }, {}],
    [{}, { key: undefined }],
    [{}, { posts: ["notes/a", "notes/b", "notes/c", "notes/d"] }],
  ]) {
    const { posts: sent, options } = fake(setup);
    await expect(notify({ posts: ["writings/new-one"], ...options, ...change })).rejects.toThrow();
    expect(sent).toEqual([]);
  }
});

test("a bad key fails even with nothing new", async () => {
  const { posts: sent, options } = fake({ lookup: 401 });
  await expect(notify({ posts: [...ALREADY_PUBLISHED], ...options })).rejects.toThrow("401");
  expect(sent).toEqual([]);
});

test("dry run sends nothing", async () => {
  const { posts: sent, options } = fake();
  await notify({ posts: ["writings/new-one"], ...options, send: false, key: undefined });
  expect(sent).toEqual([]);
});

test("sends new notes too", async () => {
  const { posts: sent, options } = fake();
  await notify({ posts: ["notes/new-note"], ...options });
  expect(sent[0].canonical_url).toBe("https://jdranpariya.com/notes/new-note/");
});

test("finds posts in every section", () => {
  const posts = publishedPosts("src");
  expect(posts).toContain("writings/neuro-ai");
  expect(posts).toContain("notes/icra-2026-vienna");
  expect(posts).toContain("library/books/sapiens");
  expect(posts).toContain("odysseys/the-codex-of-understanding");
  expect(posts).toContain("odysseys/the-codex-of-understanding/sleep");
});
