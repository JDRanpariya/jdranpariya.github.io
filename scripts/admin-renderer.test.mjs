import { test, expect } from "bun:test";
import { readFile, readdir } from "node:fs/promises";
import { buildFileTree, parseDocument, renderDocument, titleCase } from "./admin-renderer.mjs";
import { sourceDirectories, creationPath, sourceUrl, newDocument } from "./admin-authoring.mjs";
import { folderChildren, contentEntry } from "./folder-index.mjs";
import MarkdownIt from "markdown-it";
import { explicitAutoLinks } from "./markdown-links.mjs";
import { noteHtml } from "../apps/research/lib/note-authoring.mjs";
import { parseResearchHome, renderResearchHome } from "../apps/research/lib/research-home.ts";
import { discoverResearchArticles } from "../apps/research/lib/research-article-sources.mjs";
import postcss from "postcss";
import nunjucks from "nunjucks";
import { renderPage } from "../admin/lib/preview.js";

test("the shared navigation keeps its public no-JS fallback out of sandboxed previews", () => {
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader("src/_includes"), {
    autoescape: true,
  });
  // Render the real nav through renderPage so this also checks the preview
  // context, rather than passing a flag the admin might forget to supply.
  const previewEnv = {
    render: (template, context) =>
      template === "components/nav.njk" ? env.render(template, context) : "",
  };
  const html = renderPage(
    previewEnv,
    { frontmatter: {}, bodyHtml: "<p>Draft</p>" },
    "src/writings/example.md",
    [],
    { collections: {} }
  );
  expect(html).toContain('aria-label="Primary"');
  expect(html).toContain('id="mobile-menu"');
  expect(html).not.toContain("<noscript>");
  expect(html).not.toContain('aria-label="Mobile navigation"');

  const publicHtml = env.render("components/nav.njk", { page: { url: "/writings/" } });
  expect(publicHtml).toContain("<noscript>");
  expect(publicHtml).toContain('aria-label="Mobile navigation"');
  expect(publicHtml).toContain('href="/about/"');
});

test("research overview spacing uses the same responsive gap-based grid in site and preview", async () => {
  const stylesheet = postcss.parse(await readFile("apps/research/client/research.css", "utf8"));
  const selector = ".research-interest-overview > h2#areas-of-interest + ul";
  const overview = [];
  stylesheet.walkRules(selector, (rule) => overview.push(rule));
  expect(overview).toHaveLength(1);
  const utilities = overview[0].nodes.find((node) => node.name === "apply").params.split(/\s+/);
  for (const utility of ["grid", "grid-cols-1", "sm:grid-cols-2", "gap-x-10", "gap-y-6"])
    expect(utilities).toContain(utility);
  stylesheet.walkRules((rule) => {
    if (!rule.selector.includes("research-interest-overview")) return;
    for (const node of rule.nodes)
      if (node.type === "decl") expect(node.prop).not.toMatch(/^columns?$|^column-/);
  });
  const previewBuilder = await readFile("scripts/build-admin-preview.mjs", "utf8");
  expect(previewBuilder).toContain('readFile("apps/research/client/research.css", "utf8")');
});

test("every public research reading page is editable with a correct URL, searchable tree and shared preview", async () => {
  const sources = (await readdir("apps/research/site", { recursive: true }))
    .filter((path) => path.endsWith(".md"))
    .map((path) => `apps/research/site/${path}`)
    .sort();
  const articles = await discoverResearchArticles();
  expect(articles.map((page) => page.path).sort()).toEqual(sources);
  const future = { path: "apps/research/site/future-topic/reading/index.md" };
  const files = [...articles.map((page) => ({ path: page.path })), future];
  const treeFiles = (node) => [
    ...node.files,
    ...Array.from(node.directories.values()).flatMap(treeFiles),
  ];
  expect(
    treeFiles(buildFileTree(files))
      .map((file) => file.path)
      .sort()
  ).toEqual(files.map((file) => file.path).sort());
  expect(sourceDirectories(files)).not.toContain("apps/research/site");
  for (const page of articles) {
    const source = await readFile(page.path, "utf8");
    const result = renderDocument(source, page.path);
    expect(sourceUrl(page.path)).toBe(`https://research.jdranpariya.com${page.route}`);
    expect(result.researchReading).toBe(true);
    expect(result.research).toBe(true);
    expect(result.bodyHtml).toMatch(/<h1(?:\s[^>]*)?>[^<]+<\/h1>/);
    expect(result.bodyHtml).not.toContain("{#");
    expect(result.bodyHtml).not.toContain("post-hero");
    expect(treeFiles(buildFileTree(files, page.label))).toContainEqual(
      expect.objectContaining({ path: page.path })
    );
  }
  expect(renderDocument("# Future reading", future.path).researchReading).toBe(true);
  expect(sourceUrl(future.path)).toBe("https://research.jdranpariya.com/future-topic/reading/");
});

test("research branches group editable overviews and leaf pages without flattening search results", () => {
  const root = "apps/research/site";
  const bio = `${root}/bio-inspired`;
  const levin = `${bio}/levin-platonic-space`;
  const files = [
    "apps/research/content/bio-inspired/local-note.md",
    `${bio}/index.md`,
    `${levin}/index.md`,
    `${levin}/mathematics/index.md`,
    `${levin}/papers/index.md`,
    `${root}/publications/index.md`,
    `${root}/future-topic/subtopic/index.md`,
  ].map((path) => ({ path }));
  const research = (query) => buildFileTree(files, query).directories.get("Research site");
  const levinFolder = (query) => research(query).directories.get(bio).directories.get(levin);
  expect(research().directories.get("bio-inspired").files[0].path).toBe(files[0].path);
  expect(research().directories.get(bio)).toMatchObject({
    name: "Bio-inspired",
    files: [{ path: files[1].path, displayName: "Overview" }],
  });
  expect(levinFolder()).toMatchObject({
    name: "Levin Platonic Space",
    path: levin,
    articleFolder: true,
    files: [
      { path: files[2].path, displayName: "Overview", folderOverview: true },
      { path: files[3].path, displayName: "Mathematics" },
      { path: files[4].path, displayName: "Papers" },
    ],
  });
  expect(levinFolder("Mathematics").files.map((file) => file.path)).toEqual([files[3].path]);
  expect(levinFolder("Levin Platonic Space Overview").files.map((file) => file.path)).toEqual([
    files[2].path,
  ]);
  expect(research().files).toMatchObject([{ path: files[5].path, displayName: "Publications" }]);
  expect(research().directories.get(`${root}/future-topic`).files).toMatchObject([
    { path: files[6].path, displayName: "Subtopic" },
  ]);
});

test("degree abbreviations stay plain text while intentional links survive in every renderer", () => {
  const body =
    "My M.Sc., B.Sc. and Ph.D. example.com. https://example.com/research http://example.org jay@example.com [M.Sc.](https://example.edu/degree) <https://example.net/>";
  const md = new MarkdownIt({ linkify: true }).use(explicitAutoLinks);
  const renderers = [
    () => md.render(body),
    () => renderDocument(body, "src/about.md").bodyHtml,
    () => noteHtml(body, { path: "apps/research/content/example.md", title: "Example" }),
  ];
  for (const render of renderers) {
    const html = render();
    expect(html).toContain("My M.Sc., B.Sc. and Ph.D. example.com.");
    expect(html).not.toContain('href="http://M.Sc');
    expect(html).not.toContain('href="http://B.Sc');
    expect(html).not.toContain('href="http://example.com"');
    expect(html).toContain('href="https://example.com/research"');
    expect(html).toContain('href="http://example.org"');
    expect(html).toContain('href="mailto:jay@example.com"');
    expect(html).toContain('href="https://example.edu/degree"');
    expect(html).toContain('href="https://example.net/"');
  }
});

test("nested files keep their real directory and file names", () => {
  const paths = [
    "src/library/books/alchemist.md",
    "src/odysseys/codex/biology/origin.md",
    "src/odysseys/codex.md",
    "apps/research/content/research-home.md",
  ];
  const tree = buildFileTree(paths.map((path) => ({ path })));
  expect(tree.directories.size).toBe(2);
  expect(tree.directories.get("Personal site").path).toBe("src");
  expect(
    tree.directories.get("Personal site").directories.get("library").directories.get("books").path
  ).toBe("src/library/books");
  expect(
    tree.directories.get("Personal site").directories.get("library").directories.get("books")
      .files[0].path
  ).toBe(paths[0]);
  expect(tree.directories.get("Personal site").directories.get("odysseys").files[0].path).toBe(
    paths[2]
  );
  expect(
    buildFileTree(
      paths.map((path) => ({ path })),
      "research home"
    ).directories.size
  ).toBe(1);
});

test("creation targets any editable level without requiring a complete source path", () => {
  const files = [
    { path: "src/notes/topic/sub/index.md" },
    { path: "src/now/updates/2026-01-01.md" },
  ];
  expect(sourceDirectories(files)).toEqual([
    "apps/research/content",
    "src",
    "src/notes",
    "src/notes/topic",
    "src/notes/topic/sub",
  ]);
  expect(creationPath("src/notes/topic/sub", "new-note.md")).toBe(
    "src/notes/topic/sub/new-note.md"
  );
  expect(creationPath("src/notes/topic", "new-folder", "folder")).toBe(
    "src/notes/topic/new-folder/index.md"
  );
  expect(sourceUrl("src/notes/topic/new-folder/index.md")).toBe("/notes/topic/new-folder/");
  expect(sourceUrl("src/notes/topic/new-folder/entry.md")).toBe("/notes/topic/new-folder/entry/");
  for (const [directory, name] of [
    ["src/notes", "../bad"],
    ["src/notes", "a/b"],
    ["src/../other", "entry"],
    ["src/now/updates", "entry"],
    ["src/_data", "entry"],
    ["apps/research/content/../private", "entry"],
    ["apps/research/content", "research-home"],
    ["src", "admin"],
  ])
    expect(() => creationPath(directory, name)).toThrow();
});

test("research creation and preview use research routes and the shared renderer", () => {
  const path = creationPath("apps/research/content/learning", "memory", "folder");
  expect(path).toBe("apps/research/content/learning/memory/index.md");
  expect(sourceDirectories([{ path }])).toContain("apps/research/content/learning/memory");
  expect(sourceUrl(path)).toBe("https://research.jdranpariya.com/notes/learning/memory/");
  const source = newDocument({ path, title: "Memory", kind: "folder", date: "2026-10-05" });
  expect(parseDocument(source).frontmatter).toMatchObject({
    status: "draft",
    folderIndex: true,
    layout: "public.njk",
    permalink: "/notes/learning/memory/",
  });
  const preview = renderDocument(source + "## Practice\n\n- First\n- Second\n", path, [
    { path: "apps/research/content/learning/memory/test.md", frontmatter: { title: "Testing" } },
  ]);
  expect(preview.research).toBe(true);
  expect(preview.html).toContain('href="/notes/learning/memory/test/"');
  expect(preview.html).toContain("<h2>Practice</h2>");
  expect(preview.html).not.toContain("post-hero");
});

test("folder indices and nested files have explicit permalinks and usable frontmatter", () => {
  const folder = parseDocument(
    newDocument({
      path: "src/notes/topic/index.md",
      title: "Topic",
      kind: "folder",
      date: "2026-10-05",
    })
  ).frontmatter;
  expect(folder).toMatchObject({
    folderIndex: true,
    section: "folder",
    status: "draft",
    permalink: "/notes/topic/",
    layout: "layouts/folder.njk",
  });
  const page = parseDocument(
    newDocument({ path: "src/notes/topic/entry.md", title: "Entry", date: "2026-10-05" })
  ).frontmatter;
  expect(page).toMatchObject({
    section: "notes",
    status: "draft",
    permalink: "/notes/topic/entry/",
  });
  expect(
    parseDocument(
      newDocument({
        path: "src/library/books/sub/book.md",
        title: "A book",
        author: "Jay",
        date: "2026-10-05",
      })
    ).frontmatter.author
  ).toBe("Jay");
});

test("folder landing pages list only immediate children and stay out of article collections", () => {
  const item = (inputPath, title, extra = {}) => ({
    inputPath,
    url: sourceUrl(inputPath.replace(/^\.\//, "")),
    data: { title, ...extra },
  });
  const children = [
    item("./src/notes/topic/index.md", "topic", { folderIndex: true }),
    item("./src/notes/topic/entry.md", "entry"),
    item("src/notes/topic/sub/index.md", "sub", { folderIndex: true }),
    item("src/notes/topic/sub/deep.md", "deep"),
    item("src/notes/topic/draft.md", "draft", { status: "draft" }),
    item("src/notes/elsewhere.md", "elsewhere"),
  ];
  expect(
    folderChildren(children, "./src/notes/topic/index.md").map((item) => item.data.title)
  ).toEqual(["entry", "sub"]);
  expect(folderChildren(children, "src/notes/topic/index.md", true)).toHaveLength(3);
  expect(contentEntry(children[0], true)).toBe(false);
  expect(contentEntry(children[4])).toBe(false);
  expect(contentEntry(children[1])).toBe(true);
  const preview = renderDocument(
    newDocument({
      path: "src/notes/topic/index.md",
      title: "Topic",
      kind: "folder",
      date: "2026-10-05",
    }),
    "src/notes/topic/index.md",
    [{ path: "src/notes/topic/sub/index.md", frontmatter: { title: "Subfolder" } }]
  );
  expect(preview.html).toContain('href="/notes/topic/sub/"');
  expect(preview.html).toContain("Subfolder");
});

test("frontmatter handles comments, multiline descriptions and arrays", () => {
  const result = parseDocument(
    '---\ntitle: "Title: still correct" # comment\ndescription: >-\n  first line\n  second line\ntags: [ai, research]\n---\n\nBody'
  );
  expect(result.frontmatter.title).toBe("Title: still correct");
  expect(result.frontmatter.description).toBe("first line second line");
  expect(result.frontmatter.tags).toEqual(["ai", "research"]);
  expect(result.body).toContain("Body");
  expect(() => parseDocument("---\ntags: [\n---\nbody")).toThrow();
});

test("research uses its actual homepage structure with one title", async () => {
  const source = await readFile("apps/research/content/research-home.md", "utf8");
  const result = renderDocument(source, "apps/research/content/research-home.md");
  expect(result.research).toBe(true);
  expect(result.html.match(/<h1/g).length).toBe(1);
  expect(result.html).not.toContain(">research home<");
  expect(result.html).toContain('class="research-note-body research-home-body"');
  expect(result.html).toContain(renderResearchHome(parseResearchHome(source)));
  expect(result.html.match(/<li>/g)).toHaveLength((source.match(/^- /gmu) || []).length);
  expect(result.html).toContain("<h2>Areas of Interest</h2>");
  expect(result.html).toContain("<p><em>Embodied Intelligence");
  expect(result.html).toContain("<strong>Art of Formalization</strong>:");
  for (const match of source.matchAll(/^- \*\*[^*]+\*\*:/gmu))
    expect(result.html).toContain(
      noteHtml(match[0].slice(2), {})
        .replace(/<\/?p>/gu, "")
        .trim()
    );
  expect(result.html).toContain("</ul>\n<p><em>Embodied Intelligence");
  expect(result.html).toContain(
    "how to map pure math efficiently on natural sciences and engineering?"
  );
  expect(result.html).not.toContain("{#");
});

test("personal preview uses the hero title, not fullTitle or a fabricated file heading", () => {
  const result = renderDocument(
    "---\ntitle: building better judgement\nfullTitle: should not be substituted\ndescription: A description\npublished: 2026-09-16\n---\n\n## Practice\n\nKeep trying.",
    "src/notes/test.md"
  );
  expect(result.html).toContain("Building Better Judgement");
  expect(result.html).not.toContain("should not be substituted");
  expect(result.html).toContain("Sep 16, 2026");
  expect(
    renderDocument("# Authored heading\n\nBody", "src/notes/plain.md").html.match(/<h1/g).length
  ).toBe(1);
});

test("supports the site's notes, references, callouts, tasks, maths and footnotes", () => {
  const source =
    "::: note\nAn aside\n:::\n\n::: references More reading\n- source\n:::\n\n> [!quote]\n> Quote\n\n- [ ] Task\n\n$x^2$\n\nA footnote[^1]\n\n[^1]: Details";
  const result = renderDocument(source, "src/notes/test.md");
  for (const marker of [
    "subtitle-note",
    "references-block",
    "callout",
    "task-list",
    "katex",
    "footnote",
  ])
    expect(result.html).toContain(marker);
});

test("display casing matches acronyms and small words", () => {
  expect(titleCase("what is physical ai")).toBe("What Is Physical AI");
  expect(titleCase("the codex of understanding")).toBe("The Codex of Understanding");
  expect(titleCase("neuroai")).toBe("NeuroAI");
  expect(titleCase("things in my early 20s")).toBe("Things in My Early 20s");
});
