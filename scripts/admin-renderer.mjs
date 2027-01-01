import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import footnote from "markdown-it-footnote";
import callouts from "markdown-it-obsidian-callouts";
import tasks from "markdown-it-task-lists";
import container from "markdown-it-container";
import katex from "@vscode/markdown-it-katex";
import { load } from "js-yaml";
import { parseResearchHome, renderResearchHome } from "../apps/research/lib/research-home.ts";
import {
  sourceDirectories,
  creationPath,
  sourceUrl,
  documentSection,
  newDocument,
} from "./admin-authoring.mjs";
import { folderChildren } from "./folder-index.mjs";
import { noteHtml, researchRoute } from "../apps/research/lib/note-authoring.mjs";
import { researchArticle, researchSiteSourceRoot } from "../apps/research/lib/reading-pages.mjs";
import { photoGallery } from "./photo-gallery.mjs";
import { explicitAutoLinks } from "./markdown-links.mjs";

export const escapeHtml = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );

export function parseDocument(source) {
  const match = source.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  const frontmatter = match ? load(match[1]) || {} : {};
  if (typeof frontmatter !== "object" || Array.isArray(frontmatter))
    throw new Error("Frontmatter must be a YAML mapping.");
  return { frontmatter, body: match ? source.slice(match[0].length) : source };
}

export function titleCase(value) {
  const small = new Set(
    "a an and as at but by for in nor of on or so the to up yet with vs via".split(" ")
  );
  const acronyms = new Set("ai rl pid nmpc lqr mpc vlms llms gpu cpu cad ar vr".split(" "));
  const words = String(value || "").split(/(\s+)/);
  const indexes = words.map((word, i) => (/\S/.test(word) ? i : -1)).filter((i) => i >= 0);
  return words
    .map((word, i) => {
      if (!/\S/.test(word) || /^[A-Z0-9]{2,}$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (lower === "neuroai") return "NeuroAI";
      if (acronyms.has(lower)) return word.toUpperCase();
      if (i !== indexes[0] && i !== indexes.at(-1) && small.has(lower.replace(/[^a-z]/g, "")))
        return lower;
      if (/^[^a-z0-9]*[0-9]/.test(lower)) return lower;
      return lower.replace(/[a-z]/, (c) => c.toUpperCase());
    })
    .join("");
}

const md = new MarkdownIt({ html: true, linkify: true })
  .use(explicitAutoLinks)
  .use(anchor, { permalink: false })
  .use(footnote)
  .use(callouts)
  .use(tasks, { label: true })
  .use(typeof katex === "function" ? katex : katex.default)
  .use(container, "note", {
    render: (tokens, i) =>
      tokens[i].nesting === 1 ? '<blockquote class="subtitle-note">' : "</blockquote>\n",
  })
  .use(container, "references", {
    render: (tokens, i) =>
      tokens[i].nesting === 1
        ? `<details class="references-block"><summary>${escapeHtml(tokens[i].info.trim().slice(10).trim() || "References")}</summary>`
        : "</details>\n",
  });

md.use(photoGallery);

function renderResearch(source) {
  const doc = parseResearchHome(source);
  return `<div class="research-note-body research-home-body">${renderResearchHome(doc)}</div>`;
}

export function renderDocument(source, path, files = []) {
  if (path === "apps/research/content/research-home.md")
    return { html: renderResearch(source), research: true, frontmatter: {}, warnings: [] };
  const { frontmatter, body } = parseDocument(source);
  const readingPage = researchArticle(path);
  if (readingPage) {
    const articleRoutes = files.flatMap((file) => {
      const article = researchArticle(file.path);
      return article ? [{ slug: article.slug, url: article.route, title: article.label }] : [];
    });
    const bodyHtml = noteHtml(body, { path }, articleRoutes);
    return {
      html: bodyHtml,
      bodyHtml,
      frontmatter: { ...frontmatter, pageKind: readingPage.pageKind },
      research: true,
      researchReading: true,
      warnings: [],
    };
  }
  if (path.startsWith("apps/research/content/")) {
    const notes = files
      .filter(
        (file) =>
          file.path.startsWith("apps/research/content/") && !file.path.endsWith("/research-home.md")
      )
      .map((file) => ({
        path: file.path,
        url: researchRoute(file.path),
        slug: file.path
          .slice("apps/research/content/".length)
          .replace(/\.md$/, "")
          .replace(/\/index$/, ""),
        title: file.frontmatter?.title || file.path.split("/").at(-1).replace(/\.md$/, ""),
        folderIndex: file.frontmatter?.folderIndex === true,
      }));
    const note = {
      path,
      title: frontmatter.title || "",
      folderIndex: frontmatter.folderIndex === true,
    };
    return {
      html: `<div class="research-note-body">${body.startsWith("# ") ? "" : `<h1>${escapeHtml(note.title)}</h1>`}${noteHtml(body, note, notes)}</div>`,
      frontmatter,
      research: true,
      warnings: [],
    };
  }
  const warnings = [];
  const prepared = body.replace(
    /{%\s*image\s+["']([^"']+)["']\s*,?\s*["']([^"']*)["'][\s\S]*?%}/g,
    (_, src, alt) =>
      `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" data-preview-image="true">`
  );
  if (/{[%{]/.test(prepared) || /^::: interactive/m.test(prepared))
    warnings.push(
      "Template logic and interactive demos require the site build. Use the published-page link to check those."
    );
  const date = (value) => {
    if (!value) return "";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.valueOf())) return "";
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(parsed);
  };
  const hero = frontmatter.folderIndex
    ? `<header class="post-hero"><h1 class="post-hero__title">${escapeHtml(titleCase(frontmatter.title))}</h1>${frontmatter.description ? `<p class="post-hero__lead">${escapeHtml(frontmatter.description)}</p>` : ""}</header>`
    : frontmatter.title
      ? `<header class="post-hero"><h1 class="post-hero__title">${escapeHtml(titleCase(frontmatter.title))}</h1>${frontmatter.description ? `<p class="post-hero__lead">${escapeHtml(frontmatter.description)}</p>` : ""}<p class="post-hero__meta">${date(frontmatter.published)}${frontmatter.lastUpdated && date(frontmatter.lastUpdated) !== date(frontmatter.published) ? ` · Updated ${date(frontmatter.lastUpdated)}` : ""}</p><hr class="post-hero__divider"></header>`
      : "";
  const children = frontmatter.folderIndex
    ? folderChildren(
        files.map((file) => ({
          ...file,
          inputPath: file.path,
          url: sourceUrl(file.path),
          data: file.frontmatter || {
            title: file.path.split("/").at(-1).replace(/\.md$/, "").replaceAll("-", " "),
          },
        })),
        path,
        true
      )
    : [];
  const index =
    frontmatter.folderIndex && children.length
      ? `<nav aria-label="Pages in this folder"><ul class="index-list">${children.map((child) => `<li><a class="index-row" href="${escapeHtml(child.url)}"><h2 class="index-row__title">${escapeHtml(titleCase(child.data.title))}</h2></a></li>`).join("")}</ul></nav>`
      : "";
  return {
    html: `${hero}<div class="prose-site">${md.render(prepared)}</div>${index}`,
    bodyHtml: md.render(prepared),
    frontmatter,
    research: false,
    warnings,
  };
}

export function buildFileTree(files, query = "") {
  const root = { directories: new Map(), files: [] };
  const entries = files.map((file) => ({ file, article: researchArticle(file.path) }));
  // Find branches before filtering, so search cannot turn an overview into a leaf.
  const articleFolders = new Set();
  for (const { article } of entries) {
    if (!article) continue;
    const parts = article.slug.split("/");
    while (parts.length > 1) {
      parts.pop();
      articleFolders.add(parts.join("/"));
    }
  }
  const normalize = (value) => value.toLowerCase().replaceAll("-", " ");
  const search = normalize(query);
  for (const { file, article } of entries) {
    const overview = articleFolders.has(article?.slug);
    const labels = article?.label.split(" / ");
    const displayName = overview ? "Overview" : labels?.at(-1);
    if (!normalize(`${file.path} ${article?.label || ""} ${displayName || ""}`).includes(search))
      continue;
    const personal = file.path.startsWith("src/");
    const site = personal ? "Personal site" : "Research site";
    const contentRoot = personal ? "src" : "apps/research/content";
    const relative = file.path.slice((article ? researchSiteSourceRoot : contentRoot).length + 1);
    const parts = relative.split("/").slice(0, article && !overview ? -2 : -1);
    let node = root;
    let sourcePath = article ? researchSiteSourceRoot : contentRoot;
    let key = site;
    function descend(id, folder) {
      if (!node.directories.has(id))
        node.directories.set(id, { ...folder, directories: new Map(), files: [] });
      node = node.directories.get(id);
    }
    descend(site, { name: site, key, path: contentRoot });
    for (const [index, part] of parts.entries()) {
      sourcePath += `/${part}`;
      key = article ? sourcePath : `${key}/${part}`;
      descend(article ? sourcePath : part, {
        name: labels?.[index] ?? part,
        key,
        path: sourcePath,
        articleFolder: Boolean(article),
      });
    }
    node.files.push(article ? { ...file, displayName, folderOverview: overview } : file);
  }
  return root;
}

if (typeof window !== "undefined")
  window.AdminRenderer = {
    renderDocument,
    parseDocument,
    buildFileTree,
    sourceDirectories,
    creationPath,
    sourceUrl,
    documentSection,
    newDocument,
  };
