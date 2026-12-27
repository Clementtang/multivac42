// Smoke test for the live site. Compares it with the articles on origin/main,
// so run `git fetch origin` first. No credentials needed.
//
// Usage: node check-production.mjs [/articles/some-article]
// The given article (default: the newest in the feed) is checked in depth.
import { execFileSync } from "node:child_process";

const SITE = "https://multivac42.com";
const SECTIONS = [
  "/",
  "/articles/",
  "/company-research/",
  "/topic-research/",
  "/tags",
  "/archive",
  "/about",
];
const CONTENT_DIRS = ["articles", "topic-research", "company-research"];
const TIMEOUT_MS = 20_000;
const PARALLEL_REQUESTS = 8;

let failures = 0;

async function check(label, run) {
  try {
    console.log(`PASS ${label}: ${await run()}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${label}: ${error.message}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

const load = (url, init = {}) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

async function loadText(url) {
  const response = await load(new URL(url, SITE));
  expect(response.ok, `${url} returned HTTP ${response.status}`);
  return response.text();
}

async function expectAllLoad(urls) {
  const queue = [...urls];
  const broken = [];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const status = await load(new URL(url, SITE)).then(
        (response) => response.status,
        (error) => error.message,
      );
      if (status !== 200) broken.push(`${url} (${status})`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker));
  expect(broken.length === 0, `not loading: ${broken.join(", ")}`);
}

function git(args, allowNoMatch = false) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
  } catch (error) {
    if (allowNoMatch && error.status === 1) return []; // git grep: no match
    throw error;
  }
}

function publishedArticles() {
  const paths = CONTENT_DIRS.map((dir) => `:/docs/${dir}`);
  const drafts = new Set(
    git(
      ["grep", "--full-name", "-lE", "^draft: *true", "origin/main", "--", ...paths],
      true,
    ).map((line) => line.replace("origin/main:", "")),
  );
  return git(["ls-tree", "-r", "--full-tree", "--name-only", "origin/main", "docs"])
    .filter((file) => CONTENT_DIRS.some((dir) => file.startsWith(`docs/${dir}/`)))
    .filter((file) => file.endsWith(".md") && !file.endsWith("/index.md"))
    .filter((file) => !drafts.has(file))
    .map((file) => new URL(file.slice("docs".length, -".md".length), SITE).href);
}

let feed = "";

await check("sections", async () => {
  await expectAllLoad(SECTIONS);
  return `${SECTIONS.length} pages`;
});

await check("every article is live", async () => {
  const articles = publishedArticles();
  expect(articles.length > 0, "no article found on origin/main");
  const sitemap = await loadText("/sitemap.xml");
  const listed = new Set(
    [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]),
  );
  const missing = articles.filter((url) => !listed.has(url));
  expect(missing.length === 0, `not in the sitemap: ${missing.join(", ")}`);
  await expectAllLoad(listed);
  return `${articles.length} articles, ${listed.size} pages in the sitemap`;
});

await check("feeds for readers and AI", async () => {
  feed = await loadText("/feed.xml");
  expect(feed.includes("<item>"), "the RSS feed is empty");
  const llms = await loadText("/llms.txt");
  expect(llms.includes(`${SITE}/articles/`), "llms.txt lists no article");
  expect((await loadText("/llms-full.txt")).length > llms.length, "llms-full.txt is too short");
  expect((await loadText("/robots.txt")).includes("sitemap.xml"), "robots.txt lacks the sitemap");
  return "feed.xml, llms.txt, llms-full.txt, robots.txt";
});

await check("article in depth", async () => {
  const path = process.argv[2] ?? feed.match(/<item>[\s\S]*?<link>([^<]+)</)?.[1];
  expect(path, "no article to check");
  const url = new URL(path, SITE);
  expect(url.origin === SITE, `${path} is not on ${SITE}`);
  const html = await loadText(url);
  expect(/<h1[^>]*>/.test(html), "the page has no heading");
  expect(html.includes(`rel="canonical" href="${url.href}"`), "wrong canonical address");
  const images = new Set(
    [
      ...html.matchAll(/<img[^>]+src="([^"]+)"/g),
      ...html.matchAll(/property="og:image" content="([^"]+)"/g),
    ].map((match) => match[1].replaceAll("&amp;", "&")),
  );
  await expectAllLoad([...images].filter((src) => !src.startsWith("data:")));
  expect((await loadText(`${url.pathname}.md`)).trim(), "the .md version is empty");
  return `${url.pathname}, ${images.size} images`;
});

await check("unknown page", async () => {
  const response = await load(`${SITE}/verify-missing-page`);
  expect(response.status === 404, `expected 404, got ${response.status}`);
  return "HTTP 404";
});

await check("www redirects", async () => {
  const response = await load("https://www.multivac42.com/about", { redirect: "manual" });
  const target = response.headers.get("location");
  expect(target === `${SITE}/about`, `goes to ${target} (HTTP ${response.status})`);
  return target;
});

console.log(failures === 0 ? "All checks passed" : `${failures} check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
