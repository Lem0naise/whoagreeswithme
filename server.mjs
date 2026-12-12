import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import sharp from "sharp";
import { ConvexHttpClient } from "convex/browser";
import { api } from "./convex/_generated/api.js";
if (!process.env.VITE_CONVEX_URL)
  try {
    process.loadEnvFile(".env.local");
  } catch {}
const client = new ConvexHttpClient(process.env.VITE_CONVEX_URL);
const html = await readFile("dist/index.html", "utf8");
const escape = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const mime = {
  ".svg": "image/svg+xml",
  ".css": "text/css",
  ".js": "application/javascript",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.PUBLIC_ORIGIN || "http://localhost:" + port)
  .origin;
const mascots = await Promise.all(
  ["pip", "moss"].map(async (name, i) => ({
    input: await sharp(await readFile("dist/assets/" + name + ".svg"), {
      density: 180,
    })
      .resize(250)
      .png()
      .toBuffer(),
    left: i ? 645 : 305,
    top: 380,
  })),
);
async function image(title) {
  const lines = [""];
  for (const word of title.split(/\s+/)) {
    if (lines.at(-1) && (lines.at(-1) + word).length > 30) lines.push("");
    lines[lines.length - 1] += word + " ";
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
 <rect width="1200" height="630" fill="#261e2e"/>
 <rect x="30" y="30" width="1140" height="570" rx="20" fill="#392e40" stroke="#9d829f" stroke-width="2" stroke-dasharray="9 8"/>
 <g font-family="sans-serif" text-anchor="middle" fill="#ffefda">
 <text x="600" y="115" fill="#f3b6be" font-size="48" font-style="italic">whoagreeswith.me</text>
 ${lines
   .slice(0, 4)
   .map(
     (line, i) =>
       `<text x="600" y="${260 + (i - (Math.min(lines.length, 4) - 1) / 2) * 60}" font-size="52">${escape(line.slice(0, 30))}${line.length > 31 || (i === 3 && lines.length > 4) ? "…" : ""}</text>`,
   )
   .join("")}
 <text x="600" y="510" font-size="68" fill="#ffda90">♡</text></g></svg>`;
  return sharp(Buffer.from(svg)).composite(mascots).png().toBuffer();
}
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (
      /^\/assets\/[\w.-]+$/.test(url.pathname) &&
      mime[extname(url.pathname)]
    ) {
      const asset = await readFile("dist" + url.pathname);
      res.writeHead(200, {
        "Content-Type": mime[extname(url.pathname)],
        "Cache-Control": url.pathname.endsWith(".svg")
          ? "public,max-age=3600"
          : "public,max-age=31536000,immutable",
      });
      return res.end(asset);
    }
    if (!["/", "/review", "/card.png"].includes(url.pathname)) {
      res.writeHead(404);
      return res.end();
    }
    const card = new URL("/card.png", origin);
    const poll = url.searchParams.get("poll");
    const invite = url.searchParams.get("invite");
    const day = Number(url.searchParams.get("day"));
    const png = url.pathname === "/card.png";
    let title = "Three questions. Where do you stand?";
    if (poll && /^[a-z0-9]{10,64}$/.test(poll)) {
      title = (await client.query(api.referendums.preview, { poll })) || title;
      card.searchParams.set("poll", poll);
    } else if (png && url.searchParams.has("score")) {
      const s = Number(url.searchParams.get("score"));
      if (Number.isInteger(s) && s >= 0 && s <= 100) {
        title = `I scored ${s}/100 reading the room. Can you beat me?`;
        card.searchParams.set("score", String(s));
      }
    } else if (png && url.searchParams.has("rare")) {
      const r = Number(url.searchParams.get("rare"));
      if (Number.isInteger(r) && r >= 0 && r <= 100) {
        title = `I picked a ${r}% opinion. Where do you stand?`;
        card.searchParams.set("rare", String(r));
      }
    } else if (url.searchParams.has("invite")) {
      const info =
        invite && /^[a-f0-9]{32}$/.test(invite) && Number.isInteger(day)
          ? await client
              .query(api.referendums.invitePreview, { invite, day })
              .catch(() => null)
          : null;
      if (info?.avgScore != null && info.avgScore >= 70) {
        title = `I scored ${info.avgScore}/100 reading the room. Can you beat me?`;
        card.searchParams.set("score", String(info.avgScore));
      } else if (info?.rarestPct != null && info.rarestPct <= 35) {
        title = `I picked a ${info.rarestPct}% opinion. Where do you stand?`;
        card.searchParams.set("rare", String(info.rarestPct));
      } else {
        title = "How many of my answers will you match?";
        card.searchParams.set("invite", "1");
      }
    }
    if (url.pathname === "/card.png") {
      const png = await image(title);
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Cache-Control": "public,max-age=3600",
      });
      return res.end(png);
    }
    const meta = `<meta property="og:title" content="${escape(title)}"><meta property="og:image" content="${escape(card.href)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image">`;
    res.writeHead(200, { "Content-Type": "text/html;charset=utf-8" });
    res.end(html.replace("</head>", () => meta + "</head>"));
  } catch {
    res.writeHead(503);
    res.end("Temporarily unavailable");
  }
}).listen(port);
