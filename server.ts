import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";

const app = express();
const PORT = process.env.PORT || 3000;
const publicDir = path.join(process.cwd());

app.use(express.static(publicDir));

function getRequestOrigin(req: Request): string {
  const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}

app.get(["/", "/index.html"], (req: Request, res: Response) => {
  const htmlPath = path.join(publicDir, "index.html");
  let html = fs.readFileSync(htmlPath, "utf8");

  const origin = getRequestOrigin(req);
  const fullOgImage = `${origin}/pwa-512x512.png`;
  const fullPageUrl = `${origin}${req.originalUrl || "/"}`;

  const ogTags = `
    <meta property="og:type" content="website" />
    <meta property="og:title" content="ໂຮງຮຽນສອນຂັບລົດບ້ານສາມັກຄີ - Quiz ໃບຂັບຂີ່" />
    <meta property="og:description" content="ໂປຼແກມຮຽນ ແລະ ທົດສອບຄຳຖາມສອບເສັງໃບຂັບຂີ່" />
    <meta property="og:image" content="${fullOgImage}" />
    <meta property="og:url" content="${fullPageUrl}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${fullOgImage}" />
  `;

  html = html.includes("</head>") ? html.replace("</head>", `${ogTags}\n</head>`) : ogTags + html;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
