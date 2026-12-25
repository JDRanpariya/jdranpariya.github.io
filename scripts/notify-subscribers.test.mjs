import { expect, test } from "bun:test";
import { ALREADY_PUBLISHED, isPublished, notify } from "./notify-subscribers.mjs";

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
  const { posts, options } = fake({ live: [404, 200] });
  expect(await notify({ slugs: ["new-one"], ...options })).toEqual(["new-one"]);
  expect(posts).toEqual([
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
  const { posts, options } = fake({ emails: [{ canonical_url: "", body: `x ${url}` }] });
  await notify({ slugs: [...ALREADY_PUBLISHED, "new-one"], ...options });
  expect(posts).toEqual([]);
});

test("stops without sending when anything is off", async () => {
  for (const [setup, change] of [
    [{ lookup: 500 }, {}],
    [{ live: [404] }, {}],
    [{}, { key: undefined }],
    [{}, { slugs: ["a", "b", "c", "d"] }],
  ]) {
    const { posts, options } = fake(setup);
    await expect(notify({ slugs: ["new-one"], ...options, ...change })).rejects.toThrow();
    expect(posts).toEqual([]);
  }
});

test("a bad key fails even with nothing new", async () => {
  const { posts, options } = fake({ lookup: 401 });
  await expect(notify({ slugs: [...ALREADY_PUBLISHED], ...options })).rejects.toThrow("401");
  expect(posts).toEqual([]);
});

test("dry run sends nothing", async () => {
  const { posts, options } = fake();
  await notify({ slugs: ["new-one"], ...options, send: false, key: undefined });
  expect(posts).toEqual([]);
});
