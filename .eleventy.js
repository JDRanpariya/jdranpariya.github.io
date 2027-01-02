import pluginTOC from "eleventy-plugin-toc";
import pluginRSS from "@11ty/eleventy-plugin-rss";
import markdownIt from "markdown-it";
import mk from "@vscode/markdown-it-katex";
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import markdownItObsidianCallouts from "markdown-it-obsidian-callouts";
import markdownItTaskLists from "markdown-it-task-lists";
import markdownItAnchor from "markdown-it-anchor";
import markdownItFootnote from "markdown-it-footnote";
import markdownItLinkAttributes from "markdown-it-link-attributes";
import markdownItContainer from "markdown-it-container";
import Image from "@11ty/eleventy-img";
import path from "path";
import { fileURLToPath } from "url";
import { createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import { DateTime } from "luxon";
import { registerFrontmatterValidation } from "./scripts/frontmatter-schema.js";
import { folderChildren, contentEntry } from "./scripts/folder-index.mjs";
import { photoGallery } from "./scripts/photo-gallery.mjs";
import { explicitAutoLinks } from "./scripts/markdown-links.mjs";
import { jsonLdScript } from "./scripts/site-metadata.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const markdownItKatex = typeof mk === "function" ? mk : mk.default;

// Names that show up as keys in Eleventy's `collections` object but aren't
// real content tags an author wrote — either internal markers ("all",
// "__validateFrontmatter") or the names of collections defined via
// addCollection() ("books", "library", ...). Shared between the tagList
// collection filter below and src/tags/index.njk (as `nonContentTags`) so
// the two can't drift out of sync — see the addGlobalData call below.
const NON_CONTENT_TAGS = [
  "all",
  "nav",
  "post",
  "posts",
  "nowUpdates",
  "tagList",
  "tagListMulti",
  "odysseys",
  "library",
  "lectures",
  "books",
  "writings",
  "favoriteWritings",
  "writingTopics",
  "papers",
  "paper",
  "projects",
  "reckoningTheDead",
  "alchemistsHearth",
  "odyssey",
  "notes",
  "feedEntries",
  "__validateFrontmatter",
];

const FAVORITE_WRITING_SLUGS = [
  "dont-be-the-drunken-sailor",
  "it-was-right-there",
  "things-i-learned-in-my-early-20s",
  "the-idol-of-the-oracle",
  "educational-reforms-we-need",
];

export default function (eleventyConfig) {
  // Dev server: reload the whole page on change. The default DOM diffing patches the HTML
  // in place without re-running scripts, which wipes layout that deck.js sets (timelines).
  eleventyConfig.setServerOptions({ domDiff: false });

  eleventyConfig.addFilter("jsonLdScript", jsonLdScript);
  eleventyConfig.addGlobalData("nonContentTags", NON_CONTENT_TAGS);
  const includeDrafts = process.env.ELEVENTY_ENV !== "prod";
  const isContent = (item) => contentEntry(item, includeDrafts);
  eleventyConfig.addFilter("folderChildren", (items, inputPath) =>
    folderChildren(items, inputPath, includeDrafts)
  );

  // Passthrough copy — only ship assets that are directly referenced in HTML.
  // Source images in assets/images/{projects,lectures}/ are NOT copied because
  // they're processed by eleventy-img into build/img/ as optimized AVIF.
  // Only the webfont woff2 files are shipped — assets/fonts/og-static/ holds
  // OTF files used solely by scripts/generate-og-images.py at build time.
  eleventyConfig.addPassthroughCopy({ "assets/fonts/*.woff2": "assets/fonts" });
  // Self-hosted KaTeX + Prism theme CSS (was CDN-loaded from jsdelivr/unpkg).
  eleventyConfig.addPassthroughCopy({ "assets/vendor": "assets/vendor" });
  eleventyConfig.addPassthroughCopy({ "assets/css": "assets/css" });
  eleventyConfig.addPassthroughCopy({ "assets/logo": "assets/logo" });
  eleventyConfig.addPassthroughCopy({ "assets/js": "assets/js" });
  // Social cards are generated from rendered metadata after Eleventy finishes.
  eleventyConfig.addPassthroughCopy({ "assets/models": "assets/models" });
  eleventyConfig.addPassthroughCopy({ "assets/images/notecards": "assets/images/notecards" });
  eleventyConfig.addPassthroughCopy({ "assets/images/stamps": "assets/images/stamps" });
  eleventyConfig.addPassthroughCopy({ "assets/images/uploads": "assets/images/uploads" });
  eleventyConfig.addPassthroughCopy({ "src/interactive": "interactive" });
  eleventyConfig.addPassthroughCopy({ "src/robots.txt": "robots.txt" });
  // Persist the GitHub Pages custom-domain binding in every deploy artifact.
  eleventyConfig.addPassthroughCopy({ CNAME: "CNAME" });
  eleventyConfig.addPassthroughCopy({ "public/data": "data" });
  // Slide-deck media (layouts/deck.njk, src/slides/*). See docs/slides.md.
  eleventyConfig.addPassthroughCopy({ "assets/decks": "assets/decks" });

  // CSS is written directly to build/css/ by PostCSS (see package.json
  // css:build script) — no passthrough needed. A previous addPassthroughCopy("build/css")
  // here would copy build/css/ to build/build/css/, creating a ghost directory.
  eleventyConfig.setServerPassthroughCopyBehavior("passthrough");

  // Add Syntax Highlight plugin
  eleventyConfig.addPlugin(syntaxHighlight);

  // Add RSS plugin
  eleventyConfig.addPlugin(pluginRSS);

  // Add TOC plugin
  eleventyConfig.addPlugin(pluginTOC, {
    tags: ["h2", "h3"], // Include h2, h3 in TOC
    wrapper: "nav", // Wrap TOC in <nav>
    wrapperClass: "toc-list", // Add class for styling
  });

  /**
   * smartTitleCase — Title Case respecting English small-word conventions.
   *
   * Used to render Title Case display titles from lowercase frontmatter
   * (see DESIGN.md §4.2). Rules:
   *   - Keep small words lowercase unless they are the first or last word.
   *   - Keep all-caps tokens (acronyms: AI, UNIX, JAX, RL, PID, NMPC) as-is.
   *   - Capitalize everything else at its first letter; preserve internal
   *     casing so camelCase / mid-word apostrophes (don't → Don't) work.
   */
  const SMALL_WORDS = new Set([
    "a",
    "an",
    "and",
    "as",
    "at",
    "but",
    "by",
    "for",
    "in",
    "nor",
    "of",
    "on",
    "or",
    "so",
    "the",
    "to",
    "up",
    "yet",
    "with",
    "vs",
    "via",
  ]);
  // Preserve all-caps tokens (AI, UNIX, RL, NMPC) as-is, and normalize
  // known lowercase acronyms to uppercase.
  const ACRONYMS = new Set([
    "ai",
    "rl",
    "pid",
    "nmpc",
    "lqr",
    "mpc",
    "vlms",
    "llms",
    "gpu",
    "cpu",
    "cad",
    "ar",
    "vr",
  ]);
  const SPECIAL_CASING = new Map([["neuroai", "NeuroAI"]]);
  eleventyConfig.addFilter("smartTitleCase", function (str) {
    if (!str) return "";
    const words = String(str).split(/(\s+)/); // keep whitespace tokens
    const wordIdx = words.reduce((acc, w, i) => {
      if (/\S/.test(w)) acc.push(i);
      return acc;
    }, []);
    const firstIdx = wordIdx[0];
    const lastIdx = wordIdx[wordIdx.length - 1];
    return words
      .map((token, i) => {
        if (!/\S/.test(token)) return token;
        if (/^[A-Z0-9]{2,}$/.test(token)) return token;
        const lower = token.toLowerCase();
        if (SPECIAL_CASING.has(lower)) return SPECIAL_CASING.get(lower);
        if (ACRONYMS.has(lower)) return token.toUpperCase();
        const bare = lower.replace(/[^a-z]/g, "");
        if (i !== firstIdx && i !== lastIdx && SMALL_WORDS.has(bare)) {
          return lower;
        }
        // Tokens starting with a digit stay lowercase (20s, 2nd, 5x).
        if (/^[^a-z0-9]*[0-9]/.test(lower)) return lower;
        // Capitalize first alphabetic char of the token, keep rest lowercase.
        return lower.replace(/([a-z])/, (c) => c.toUpperCase());
      })
      .join("");
  });

  // Frontmatter schema validation — fails build if content is malformed.
  registerFrontmatterValidation(eleventyConfig);
  // Configure Markdown with anchors, footnotes, and external link attributes
  const md = markdownIt({ html: true, linkify: true })
    .use(explicitAutoLinks)
    .use(markdownItAnchor, { permalink: false })
    .use(markdownItFootnote)
    .use(markdownItObsidianCallouts)
    .use(markdownItTaskLists, { label: true })
    .use(markdownItKatex)
    .use(markdownItLinkAttributes, {
      // Apply only to external links
      matcher(href) {
        return href.startsWith("http");
      },
      attrs: {
        target: "_blank",
        rel: "noopener noreferrer",
      },
    })
    .use(markdownItContainer, "note", {
      render(tokens, idx) {
        if (tokens[idx].nesting === 1) {
          return `<blockquote class="subtitle-note">`;
        } else {
          return `</blockquote>\n`;
        }
      },
    })
    .use(markdownItContainer, "references", {
      render(tokens, idx) {
        if (tokens[idx].nesting === 1) {
          const label = tokens[idx].info.trim().slice("references".length).trim() || "References";
          return `<details class="references-block">\n<summary>${escapeAttr(label)}</summary>\n`;
        } else {
          return `</details>\n`;
        }
      },
    })
    .use(markdownItContainer, "interactive", {
      validate(params) {
        return params.trim().match(/^interactive\s+(.+)$/);
      },
      render(tokens, idx) {
        const token = tokens[idx];
        if (token.nesting === 1) {
          const match = token.info.trim().match(/^interactive\s+(.+)$/);
          const type = match ? match[1].trim() : "custom";

          // Collect content between ::: markers as config, and HIDE those tokens
          // so markdown-it doesn't also render them as paragraphs.
          const configLines = [];
          let i = idx + 1;
          while (i < tokens.length && tokens[i].nesting !== -1) {
            if (tokens[i].type === "inline" && tokens[i].content) {
              configLines.push(tokens[i].content);
              // Hide the token and its wrapping paragraph
              tokens[i].content = "";
              tokens[i].children = [];
              tokens[i].hidden = true;
            } else if (
              tokens[i].type === "paragraph_open" ||
              tokens[i].type === "paragraph_close"
            ) {
              tokens[i].hidden = true;
            } else if (tokens[i].type === "fence" && tokens[i].content) {
              configLines.push("code:" + encodeURIComponent(tokens[i].content.trim()));
              tokens[i].content = "";
              tokens[i].hidden = true;
            }
            i++;
          }

          const config = parseInteractiveConfig(configLines.join("\n"));
          const { id, src, caption, fallback, code, ...rest } = config;
          const configJson = JSON.stringify(rest).replace(/"/g, "&quot;");
          const esc = (s) =>
            String(s || "")
              .replace(/&/g, "&amp;")
              .replace(/"/g, "&quot;");

          let html = '<figure class="interactive"';
          if (id) html += ' id="' + esc(id) + '"';
          html += ' data-interactive="' + esc(type) + '"';
          if (src) html += ' data-src="' + esc(src) + '"';
          if (code) html += ' data-code="' + esc(decodeURIComponent(code)) + '"';
          html += ' data-config="' + configJson + '"';
          if (rest.height) html += ' style="min-height:' + rest.height + 'px"';
          html += ">";
          html += '<div class="interactive__canvas" aria-busy="true">';
          if (fallback) {
            html +=
              '<noscript><img src="' +
              esc(fallback) +
              '" alt="' +
              esc(caption || "") +
              '" loading="lazy"></noscript>';
          } else {
            html +=
              '<noscript><p class="text-ink-muted italic">This interactive requires JavaScript.</p></noscript>';
          }
          html += "</div>";
          if (caption) html += "<figcaption>" + caption + "</figcaption>";
          html += "</figure>";
          return html;
        } else {
          // Closing token — check if the next token is a stray paragraph_close
          // that wraps the container and hide it.
          if (idx + 1 < tokens.length && tokens[idx + 1].type === "paragraph_close") {
            tokens[idx + 1].hidden = true;
          }
          return "";
        }
      },
    });

  // Helper for parsing ::: interactive config blocks
  function parseInteractiveConfig(text) {
    const config = {};
    for (const line of text.split("\n")) {
      const match = line.match(/^\s*([\w-]+):\s*(.+)\s*$/);
      if (match) {
        let [, key, value] = match;
        value = value.replace(/^["']|["']$/g, "");
        if (/^\d+(\.\d+)?$/.test(value)) value = Number(value);
        if (value === "true") value = true;
        if (value === "false") value = false;
        config[key] = value;
      }
    }
    return config;
  }

  // Override the default markdown-it image renderer to process images through
  // @11ty/eleventy-img at build time. This ensures that ![alt](src) in markdown
  // produces optimized AVIF with width/height/loading="lazy" — matching the
  // {% image %} shortcode output. Without this, markdown images bypass the
  // pipeline and ship as unoptimized raw files.
  const defaultImageRender =
    md.renderer.rules.image ||
    function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };

  md.renderer.rules.image = function (tokens, idx, options, env, self) {
    const token = tokens[idx];
    const src = token.attrGet("src") || "";
    const alt = token.content || "";

    // Skip external URLs and data URIs — only optimize local assets
    if (/^(https?:\/\/|data:)/.test(src)) {
      return defaultImageRender(tokens, idx, options, env, self);
    }

    // Resolve relative paths (e.g. ../../assets/images/projects/kosha_demo.jpg)
    // to absolute paths from the project root.
    let resolvedPath = src;
    if (src.startsWith("/assets/")) {
      resolvedPath = path.join(__dirname, "assets", src.slice("/assets/".length));
    } else if (src.startsWith("assets/")) {
      resolvedPath = path.join(__dirname, src);
    } else if (src.startsWith("../../assets/")) {
      resolvedPath = path.join(__dirname, src.replace(/^\.\.\/\.\.\//, ""));
    } else if (src.startsWith("../")) {
      // Generic relative — resolve from project root assuming assets/ prefix
      resolvedPath = path.join(__dirname, src.replace(/^(\.\.\/)+/, ""));
    }

    // We can't use async here (markdown-it render is sync), so we check if the
    // file was already processed by eleventy-img in a previous run (output exists
    // in build/img/). If not, return a lazy <img> with the original src and let
    // the passthrough copy handle it. The {% image %} shortcode handles async
    // properly — this is a best-effort fallback for markdown content.
    //
    // For a fully async solution we'd need eleventy-img's sync API or a
    // pre-processing step. Use Image.statsSync for sync processing:
    try {
      const imageOpts = {
        widths: [400, 800, 1600, null],
        formats: ["avif"],
        outputDir: "./build/img/",
        urlPath: "/img/",
      };
      const metadata = Image.statsSync(resolvedPath, imageOpts);
      const avifs = metadata.avif;
      const largest = avifs[avifs.length - 1];
      const srcset = avifs.map((img) => `${img.url} ${img.width}w`).join(", ");

      // Also run the actual generation (sync won't write files, just stats).
      // Fire-and-forget: statsSync already computed the URLs this render
      // returns, so this call is purely to trigger the file write. An
      // unhandled rejection here would otherwise crash the whole build.
      Image(resolvedPath, imageOpts).catch((err) => {
        console.warn(`[md-image] background generation failed for ${src}: ${err.message}`);
      });

      // Prose content sits in a column capped at 42.5rem (680px) — see the
      // grid-cols-[1fr_min(42.5rem,100%)_1fr] layout in post.njk.
      return `<img src="${largest.url}" srcset="${srcset}" sizes="(min-width: 1024px) 680px, 100vw" alt="${escapeAttr(alt)}" loading="lazy" width="${largest.width}" height="${largest.height}">`;
    } catch (e) {
      console.warn(`[md-image] optimization failed for ${src}: ${e.message}. Using raw src.`);
      return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" loading="lazy">`;
    }
  };

  md.use(photoGallery);

  // Suppress hidden paragraph tokens (used by ::: interactive to consume
  // config lines without rendering them as <p> tags).
  const origParagraphOpen =
    md.renderer.rules.paragraph_open ||
    function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };
  const origParagraphClose =
    md.renderer.rules.paragraph_close ||
    function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };

  md.renderer.rules.paragraph_open = function (tokens, idx, options, env, self) {
    if (tokens[idx].hidden) return "";
    return origParagraphOpen(tokens, idx, options, env, self);
  };
  md.renderer.rules.paragraph_close = function (tokens, idx, options, env, self) {
    if (tokens[idx].hidden) return "";
    return origParagraphClose(tokens, idx, options, env, self);
  };

  eleventyConfig.setLibrary("md", md);

  // Image optimization shortcode.
  //
  // Accepts:
  //   - local path under assets/   — optimized to AVIF at original width
  //   - absolute URL (http/https)  — fetched at build time, cached under .cache/,
  //                                  emitted as a local AVIF in /img/
  //
  // Both paths go through @11ty/eleventy-img so the returned <img> always has
  // width/height (fixes CLS) and a single AVIF source (smaller than JPEG/PNG).
  //
  // On fetch failure (network down, 404) we warn and fall back to the raw src
  // so the build does not hard-fail. Watch build logs for "image optimization
  // failed" and fix the source URL in frontmatter if a cover silently breaks.
  function escapeAttr(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  eleventyConfig.addNunjucksAsyncShortcode(
    "image",
    async function (src, alt, className = "", sizes = "100vw") {
      if (!src) return "";

      const isRemote = /^https?:\/\//.test(src);
      let inputPath = src;
      if (!isRemote) {
        if (src.startsWith("/assets/")) {
          inputPath = path.join(__dirname, "assets", src.slice("/assets/".length));
        } else if (src.startsWith("assets/")) {
          inputPath = path.join(__dirname, src);
        }
      }

      const altAttr = escapeAttr(alt);
      const classAttr = escapeAttr(className);
      const sizesAttr = escapeAttr(sizes);

      try {
        const metadata = await Image(inputPath, {
          widths: [400, 800, 1600, null],
          formats: ["avif"],
          outputDir: "./build/img/",
          urlPath: "/img/",
          // Remote-only options; ignored for local inputs.
          cacheOptions: {
            duration: "30d",
            directory: ".cache",
            removeUrlQueryParams: false,
          },
        });

        const avifs = metadata.avif;
        const largest = avifs[avifs.length - 1];
        const srcset = avifs.map((img) => `${img.url} ${img.width}w`).join(", ");
        return `<img src="${largest.url}" srcset="${srcset}" sizes="${sizesAttr}" alt="${altAttr}" loading="lazy" class="${classAttr}" width="${largest.width}" height="${largest.height}">`;
      } catch (e) {
        console.warn(
          `[image] optimization failed for ${src}: ${e.message}. Falling back to raw src.`
        );
        return `<img src="${escapeAttr(src)}" alt="${altAttr}" loading="lazy" class="${classAttr}">`;
      }
    }
  );

  eleventyConfig.addCollection("books", (collection) => {
    return collection
      .getFilteredByGlob("src/library/books/**/*.md")
      .filter(isContent)
      .sort((a, b) => {
        // compare titles alphabetically, case-insensitive
        let titleA = a.data.title.toLowerCase();
        let titleB = b.data.title.toLowerCase();
        if (titleA < titleB) return -1;
        if (titleA > titleB) return 1;
        return 0;
      });
  });

  eleventyConfig.addCollection("lectures", (collection) =>
    collection.getFilteredByGlob("src/library/lectures/**/*.md").filter(isContent)
  );

  eleventyConfig.addCollection("papers", (collection) =>
    collection.getFilteredByGlob("src/library/papers/**/*.md").filter(isContent)
  );
  // Projects

  eleventyConfig.addCollection("projects", (collection) =>
    collection.getFilteredByGlob("src/projects/**/*.md").filter(isContent)
  );

  // odysseys
  eleventyConfig.addCollection("odysseys", (collection) =>
    collection.getFilteredByGlob("src/odysseys/**/*.md").filter(isContent)
  );

  eleventyConfig.addCollection("reckoningTheDead", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("src/odysseys/reckoning-the-dead/**/*.md")
      .filter(isContent);
  });

  eleventyConfig.addCollection("alchemistsHearth", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("src/odysseys/the-alchemists-hearth/**/*.md")
      .filter(isContent);
  });

  // Powers the "Read Next" fallback in post.njk, which looks up
  // collections[section] — odyssey subpages set section: "odyssey" (singular),
  // so without this the lookup silently fell through to collections.writings.
  eleventyConfig.addCollection("odyssey", function (collectionApi) {
    return collectionApi.getFilteredByGlob("src/odysseys/**/*.md").filter(isContent);
  });

  eleventyConfig.addFilter("limit", (arr, limit) => arr.slice(0, limit));

  // Return the single best related post from a collection.
  // Priority: manual readNext override > same-series next > Jaccard tag similarity.
  // Called from templates as: collection | relatedPosts(page.url, tags, series, readNext, allCollection)
  eleventyConfig.addFilter(
    "relatedPosts",
    function (collection, pageUrl, tags, series, readNext, allCollection) {
      if (!collection || !pageUrl) return [];

      // 1. Manual override — search all content since readNext can cross sections
      if (readNext) {
        const searchIn = allCollection || collection;
        const manual = searchIn.find((item) => item.url === readNext);
        if (manual) return [manual];
      }

      // 2. Algorithmic fallback
      const postTags = new Set(tags || []);
      const postSeries = series && series.name;
      const postSeriesOrder = series && series.order;

      const scored = collection
        .filter((item) => item.url !== pageUrl)
        .map((item) => {
          const itemTags = new Set(item.data.tags || []);
          const intersection = [...postTags].filter((t) => itemTags.has(t)).length;
          const union = new Set([...postTags, ...itemTags]).size;
          const jaccard = union > 0 ? intersection / union : 0;

          let score = jaccard;

          // Strong boost for same-series; prefer the next post in sequence
          if (postSeries && item.data.series && item.data.series.name === postSeries) {
            score += 1;
            // Prefer the immediately next entry in the series
            if (postSeriesOrder && item.data.series.order === postSeriesOrder + 1) {
              score += 0.5;
            }
          }

          return { item, score };
        })
        .filter(({ score }) => score > 0)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          // Tiebreak: more recent first
          return new Date(b.item.data.published || 0) - new Date(a.item.data.published || 0);
        });

      return scored.length ? [scored[0].item] : [];
    }
  );

  const isDev = process.env.ELEVENTY_ENV !== "prod";

  // Draft pages are already filtered out of collections (listings, tags,
  // sitemap, feed) below, but Eleventy still writes the HTML file for any
  // input that isn't explicitly skipped — so a draft was reachable by
  // direct URL and indexable in prod. Skip the write entirely instead.
  eleventyConfig.addGlobalData("eleventyComputed", {
    permalink: (data) => {
      if (!isDev && data.status === "draft") return false;
      return data.permalink;
    },
  });

  eleventyConfig.addCollection("writings", function (collection) {
    return collection
      .getFilteredByGlob("src/writings/**/*.md")
      .filter(isContent)
      .sort((a, b) => new Date(b.data.published) - new Date(a.data.published));
  });

  eleventyConfig.addCollection("favoriteWritings", function (collection) {
    const publishedBySlug = new Map(
      collection
        .getFilteredByGlob("src/writings/**/*.md")
        .filter(isContent)
        .map((item) => [path.basename(item.inputPath, ".md"), item])
    );

    return FAVORITE_WRITING_SLUGS.map((slug) => {
      const writing = publishedBySlug.get(slug);
      if (!writing) {
        throw new Error(`Favorite writing is missing or still a draft: ${slug}`);
      }
      return writing;
    });
  });

  eleventyConfig.addCollection("writingTopics", function (collection) {
    const topics = new Set();
    collection
      .getFilteredByGlob("src/writings/**/*.md")
      .filter((item) => contentEntry(item))
      .forEach((item) => {
        for (const tag of item.data.tags || []) {
          if (!NON_CONTENT_TAGS.includes(tag)) topics.add(tag);
        }
      });
    return Array.from(topics).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" })
    );
  });

  eleventyConfig.addCollection("notes", function (collection) {
    return collection
      .getFilteredByGlob("src/notes/**/*.md")
      .filter(isContent)
      .sort((a, b) => new Date(b.data.published) - new Date(a.data.published));
  });

  eleventyConfig.addFilter("filterByTag", function (collection, tag) {
    return collection.filter(
      (item) => item.data.status !== "draft" && (item.data.tags || []).includes(tag)
    );
  });

  // Create collections for each tag
  eleventyConfig.addCollection("tagList", function (collections) {
    const tagSet = new Set();
    collections.getAll().forEach((item) => {
      if (item.data.status === "draft") return;
      if ("tags" in item.data) {
        let tags = item.data.tags;
        tags = tags.filter((tag) => !NON_CONTENT_TAGS.includes(tag));
        for (const tag of tags) {
          tagSet.add(tag);
        }
      }
    });
    return Array.from(tagSet).sort();
  });

  // Tags with only one tagged item usually make a thin, low-value page.
  // Writing topics are the exception: they are navigable from the homepage,
  // so each needs a real destination even while the collection is still small.
  eleventyConfig.addCollection("tagListMulti", function (collections) {
    const tagCounts = new Map();
    const writingTopics = new Set();
    collections.getAll().forEach((item) => {
      if (item.data.status === "draft") return;
      if ("tags" in item.data) {
        let tags = item.data.tags;
        tags = tags.filter((tag) => !NON_CONTENT_TAGS.includes(tag));
        for (const tag of tags) {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
        }
      }
    });
    collections
      .getFilteredByGlob("src/writings/*.md")
      .filter((item) => item.data.status !== "draft")
      .forEach((item) => {
        for (const tag of item.data.tags || []) writingTopics.add(tag);
      });
    return Array.from(tagCounts.entries())
      .filter(([tag, count]) => count >= 2 || writingTopics.has(tag))
      .map(([tag]) => tag)
      .sort();
  });

  // Add this within your module.exports = function(eleventyConfig) { ... };
  eleventyConfig.addCollection("nowUpdates", function (collectionApi) {
    return collectionApi.getFilteredByGlob("src/now/updates/*.md").sort((a, b) => {
      return b.date - a.date; // Sort by date descending
    });
  });

  // Helper: normalize diverse date fields (published / date / year) to a Date for sorting
  function getPostDate(item) {
    const raw = item.data.published || item.data.date || item.data.year;
    if (!raw) return null;
    if (typeof raw === "number") return new Date(raw, 0, 1); // e.g. year: 1972
    if (raw instanceof Date) return raw;
    return new Date(raw);
  }

  // Older Now updates remain in the archive, but do not arrive in readers as a backfill.
  const nowFeedStart = new Date("2026-09-19T00:00:00Z");

  // Unified feed collection — all published content, sorted reverse-chronological
  eleventyConfig.addCollection("feedEntries", function (collectionApi) {
    return [
      ...collectionApi.getFilteredByGlob("src/writings/**/*.md").filter(isContent),
      ...collectionApi.getFilteredByGlob("src/notes/**/*.md").filter(isContent),
      ...collectionApi.getFilteredByGlob("src/library/books/**/*.md").filter(isContent),
      ...collectionApi.getFilteredByGlob("src/library/lectures/**/*.md").filter(isContent),
      ...collectionApi.getFilteredByGlob("src/projects/**/*.md").filter(isContent),
      ...collectionApi.getFilteredByGlob("src/odysseys/**/*.md").filter(isContent),
      ...collectionApi
        .getFilteredByGlob("src/now/updates/*.md")
        .filter((item) => getPostDate(item) >= nowFeedStart),
    ]
      .filter((item) => getPostDate(item) !== null)
      .sort((a, b) => getPostDate(b) - getPostDate(a));
  });

  // Normalize year-only entries (e.g. papers with year: 1972) to a Date
  // so the RSS plugin's dateToRfc3339 filter receives a proper Date object
  eleventyConfig.addFilter("yearToDate", function (year) {
    if (!year) return null;
    if (typeof year === "number") return new Date(year, 0, 1);
    return new Date(year);
  });

  // Helper filter to group by year/month for the archive
  eleventyConfig.addFilter("groupUpdatesByYearMonth", (updates) => {
    const grouped = {};
    updates.forEach((update) => {
      const year = update.date.getFullYear();
      const month = update.date.toLocaleString("default", { month: "long" });
      if (!grouped[year]) grouped[year] = {};
      if (!grouped[year][month]) grouped[year][month] = [];
      grouped[year][month].push(update);
    });

    // Convert to array and sort years descending (newest first)
    const sortedYears = Object.keys(grouped)
      .sort((a, b) => b - a) // 2026, 2025, 2024...
      .map((year) => [year, grouped[year]]);

    return sortedYears;
  });

  // Dates are parsed with `new Date(str)`, which treats a bare YYYY-MM-DD
  // string as UTC midnight. Formatting that with the local zone (Luxon's
  // default) shifts the displayed date back a day in any negative-UTC-offset
  // environment. Pin the zone to "utc" so formatting matches parsing.
  eleventyConfig.addFilter("formatDate", (published) => {
    if (!published) return "";
    const date = published instanceof Date ? published : new Date(published);
    return DateTime.fromJSDate(date, { zone: "utc" }).toFormat("LLL d, yyyy"); // Sep 15, 2025
  });

  // Cache-busting: appends a short content hash as a query string to asset URLs.
  // Usage in templates: href="/css/style.css{{ '/css/style.css' | cacheBust }}"
  eleventyConfig.addFilter("cacheBust", (filePath) => {
    let fullPath = path.join(__dirname, "build", filePath);
    if (!existsSync(fullPath) && String(filePath).startsWith("/assets/")) {
      fullPath = path.join(__dirname, String(filePath).slice(1));
    }
    if (!existsSync(fullPath)) return "";
    const content = readFileSync(fullPath);
    const hash = createHash("md5").update(content).digest("hex").slice(0, 8);
    return "?v=" + hash;
  });

  // ISO 8601 date string for <time datetime>, structured data, and meta tags.
  // Outputs YYYY-MM-DD (date-only) which is valid for datetime attrs and Schema.org.
  eleventyConfig.addFilter("isoDate", (dateInput) => {
    if (!dateInput) return "";
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    return DateTime.fromJSDate(date, { zone: "utc" }).toISODate(); // 2026-02-15
  });

  // Full ISO 8601 with time + offset for Open Graph article:published_time.
  eleventyConfig.addFilter("isoDateTime", (dateInput) => {
    if (!dateInput) return "";
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    return DateTime.fromJSDate(date, { zone: "utc" }).toISO(); // 2026-02-15T00:00:00.000Z
  });

  eleventyConfig.addFilter("dateToFormat", (dateObj, format = "yyyy-MM-dd") => {
    // Corrected to handle potential string inputs
    const dt =
      dateObj instanceof Date
        ? DateTime.fromJSDate(dateObj, { zone: "utc" })
        : DateTime.fromISO(dateObj.toString(), { zone: "utc" });
    return dt.toFormat(format); // e.g., 2025-10-28
  });

  // ------------------------------------------------------------------
  // Guestbook helpers — sanitise a user-submitted "URL" field and
  // render relative dates à la Eva Decker's guestbook. Kept next to
  // each other so new contributors see them as a pair.
  // ------------------------------------------------------------------

  // Find an object in an array by matching a property value — a
  // Nunjucks-friendly replacement for Jinja's `selectattr(attr, "equalto",
  // value) | first` idiom. Nunjucks' `selectattr` only takes a 2-argument
  // truthy check, not Jinja's 3-argument test form, so that idiom silently
  // returns the wrong item instead of the match. Used by the
  // guestbook template to resolve each entry.theme string into its
  // notecardThemes registry record.
  //
  //   {% set theme = themes | findBy("key", entry.theme) %}
  eleventyConfig.addFilter("findBy", (arr, key, value) => {
    if (!Array.isArray(arr)) return null;
    return arr.find((item) => item && item[key] === value) || null;
  });

  // Normalise a "URL" form field into { isUrl, href } — Google Form
  // respondents sometimes paste "example.com", "https://…", a city
  // name ("Erlangen"), or leave it blank. We want:
  //   ""            -> { isUrl: false }
  //   "Erlangen"    -> { isUrl: false } (no dot or scheme -> not a URL)
  //   "example.com" -> { isUrl: true,  href: "https://example.com" }
  //   "https://x.y" -> { isUrl: true,  href: "https://x.y" }
  eleventyConfig.addFilter("toHref", (raw) => {
    if (!raw) return { isUrl: false };
    const s = String(raw).trim();
    if (!s) return { isUrl: false };
    const lower = s.toLowerCase();
    if (lower.startsWith("http://") || lower.startsWith("https://")) {
      return { isUrl: true, href: s };
    }
    // Bare domain heuristic — must contain a dot, no spaces, and the
    // TLD segment must be >= 2 alphanumeric chars. Keeps "Erlangen"
    // from being promoted to a link while still catching "ky.fyi",
    // "example.com", "a.bc".
    if (/^[^\s]+\.[a-z0-9]{2,}$/i.test(s)) {
      return { isUrl: true, href: "https://" + s };
    }
    return { isUrl: false };
  });

  // Guestbook / notecard date formatter — mirrors Eva Decker's
  // guestbook phrasing:
  //   < 1 min            -> "just now"
  //   < 1 hour           -> "N minutes ago" ("a minute ago" at N=1)
  //   < 1 day            -> "N hours ago"   ("an hour ago" at N=1)
  //   < 1 week           -> "N days ago"    ("yesterday" at N=1)
  //   same calendar year -> "23 Apr"
  //   past years         -> "23 Apr 2025"
  //
  // Input may be an ISO date string ("2026-04-26") or a full ISO
  // timestamp ("2026-04-26T12:29:02"). Date-only strings are anchored
  // to local midnight. `now` is overridable for tests.
  eleventyConfig.addFilter("relativeDate", (raw, now) => {
    if (!raw) return "";
    const dt = raw instanceof Date ? DateTime.fromJSDate(raw) : DateTime.fromISO(String(raw));
    if (!dt.isValid) return "";
    const currentTime = now || DateTime.now();

    const diffMin = currentTime.diff(dt, "minutes").minutes;
    if (diffMin < 1) return "just now";
    if (diffMin < 60) {
      const n = Math.round(diffMin);
      return n === 1 ? "a minute ago" : n + " minutes ago";
    }
    const diffH = currentTime.diff(dt, "hours").hours;
    if (diffH < 24) {
      const n = Math.round(diffH);
      return n === 1 ? "an hour ago" : n + " hours ago";
    }
    const diffD = currentTime.diff(dt, "days").days;
    if (diffD < 7) {
      const n = Math.round(diffD);
      if (n === 1) return "yesterday";
      return n + " days ago";
    }
    // Absolute date. Include the year only if the entry is from a
    // previous calendar year — keeps the current year's list visually
    // light, while older entries still disambiguate.
    return dt.year === currentTime.year ? dt.toFormat("d LLL") : dt.toFormat("d LLL yyyy");
  });

  // Fix stray </p> tags that markdown-it-container leaves after block-level
  // elements like <figure>. This happens because the container's inner content
  // tokens are hidden but their wrapping paragraph structure persists.
  eleventyConfig.addTransform("fix-interactive-html", function (content) {
    if (this.outputPath && this.outputPath.endsWith(".html")) {
      return content.replace(/<\/figure><\/p>/g, "</figure>");
    }
    return content;
  });

  // Minify HTML in production
  if (process.env.ELEVENTY_ENV === "prod") {
    eleventyConfig.addTransform("minify-html", async function (content) {
      if (this.outputPath && this.outputPath.endsWith(".html")) {
        const { minify } = await import("html-minifier-terser");
        return minify(content, {
          collapseWhitespace: true,
          conservativeCollapse: true, // Preserve at least one space between inline elements
          removeComments: true,
          ignoreCustomFragments: [/<script[\s\S]*?<\/script>/],
        });
      }
      return content;
    });
  }

  return {
    dir: { input: "src", output: "build" },
    markdownTemplateEngine: "njk",
  };
}
