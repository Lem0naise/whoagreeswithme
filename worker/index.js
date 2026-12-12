import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm?module";
import font from "./PatrickHand.ttf?inline";
import pip from "../public/assets/pip.svg?raw";
import moss from "../public/assets/moss.svg?raw";

const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
const escape = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let ready;
async function image(title) {
  await (ready ??= initWasm(wasm));
  const lines = [""];
  for (const word of title.split(/\s+/)) {
    if (lines.at(-1) && lines.at(-1).length + word.length > 34) lines.push("");
    lines[lines.length - 1] += word + " ";
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
 <rect width="1200" height="630" fill="#261e2e"/>
 <rect x="30" y="30" width="1140" height="570" rx="20" fill="#392e40" stroke="#9d829f" stroke-width="2" stroke-dasharray="9 8"/>
 <g font-family="Patrick Hand" text-anchor="middle" fill="#ffefda">
 <text x="600" y="110" fill="#f3b6be" font-size="52">whoagreeswith.me</text>
 ${lines
   .slice(0, 4)
   .map(
     (line, i) =>
       `<text x="600" y="${253 + (i - (Math.min(lines.length, 4) - 1) / 2) * 62}" font-size="57">${escape(line.slice(0, 34))}${line.length > 35 || (i === 3 && lines.length > 4) ? "…" : ""}</text>`,
   )
   .join("")}
 </g>${[pip, moss].map((art, i) => `<g transform="translate(${i ? 645 : 305} 380) scale(1.55)">${art.slice(art.indexOf(">") + 1, art.lastIndexOf("</svg>"))}</g>`).join("")}</svg>`;
  const renderer = new Resvg(svg, {
    font: {
      fontBuffers: [
        Uint8Array.from(atob(font.split(",")[1]), (c) => c.charCodeAt(0)),
      ],
    },
  });
  try {
    const rendered = renderer.render();
    try {
      return rendered.asPng();
    } finally {
      rendered.free();
    }
  } finally {
    renderer.free();
  }
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === "http:" && url.hostname === "whoagreeswith.me") {
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }
    if (!["/", "/review", "/card.png"].includes(url.pathname))
      return env.ASSETS.fetch(request);
    const card = new URL("/card.png", url);
    const poll = url.searchParams.get("poll");
    const isPoll = poll && /^[a-z0-9]{10,64}$/.test(poll);
    const invite = url.searchParams.get("invite");
    const day = Number(url.searchParams.get("day"));
    const png = url.pathname === "/card.png";
    let title = "Three questions. Where do you stand?";
    if (isPoll) {
      card.searchParams.set("poll", poll);
      title =
        (await client
          .query(api.referendums.preview, { poll })
          .catch(() => null)) || title;
    } else if (png && url.searchParams.has("score")) {
      const s = Number(url.searchParams.get("score"));
      if (Number.isInteger(s) && s >= 0 && s <= 100) {
        card.searchParams.set("score", String(s));
        title = `I scored ${s}/100 reading the room. Can you beat me?`;
      }
    } else if (png && url.searchParams.has("rare")) {
      const r = Number(url.searchParams.get("rare"));
      if (Number.isInteger(r) && r >= 0 && r <= 100) {
        card.searchParams.set("rare", String(r));
        title = `I picked a ${r}% opinion. Where do you stand?`;
      }
    } else if (url.searchParams.has("invite")) {
      const info =
        invite && /^[a-f0-9]{32}$/.test(invite) && Number.isInteger(day)
          ? await client
              .query(api.referendums.invitePreview, { invite, day })
              .catch(() => null)
          : null;
      if (info?.avgScore != null && info.avgScore >= 70) {
        card.searchParams.set("score", String(info.avgScore));
        title = `I scored ${info.avgScore}/100 reading the room. Can you beat me?`;
      } else if (info?.rarestPct != null && info.rarestPct <= 35) {
        card.searchParams.set("rare", String(info.rarestPct));
        title = `I picked a ${info.rarestPct}% opinion. Where do you stand?`;
      } else {
        card.searchParams.set("invite", "1");
        title = "How many of my answers will you match?";
      }
    }
    if (png) {
      const cached = await caches.default.match(card.href);
      if (cached) return cached;
      const response = new Response(await image(title), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public,max-age=3600",
        },
      });
      ctx.waitUntil(caches.default.put(card.href, response.clone()));
      return response;
    }
    const html = await env.ASSETS.fetch(new URL("/", url));
    const robots =
      url.pathname === "/review"
        ? '<meta name="robots" content="noindex,nofollow">'
        : "";
    const meta = `${robots}<meta property="og:title" content="${escape(title)}"><meta property="og:image" content="${escape(card.href)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary_large_image">`;
    return new Response(
      (await html.text()).replace("</head>", () => meta + "</head>"),
      {
        headers: {
          "Content-Type": "text/html;charset=utf-8",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  },
};
