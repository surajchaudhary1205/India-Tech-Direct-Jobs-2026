#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE_ORIGIN = "https://rolecircuit.pages.dev";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function escapeMd(text) {
  return String(text || "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatCompany(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  return raw === raw.toLowerCase() ? raw.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : raw;
}

function companySlug(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

function formatAts(kind) {
  const k = String(kind || "").toLowerCase();
  if (k === "greenhouse") return "Greenhouse";
  if (k === "ashby") return "Ashby";
  if (k === "lever") return "Lever";
  if (k === "smartrecruiters") return "SmartRecruiters";
  if (k === "remotive") return "Remotive";
  if (k === "jobicy") return "Jobicy";
  return "Direct ATS";
}

function parseDateMs(val) {
  if (val == null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) && val > 0 ? val : null;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function formatAgeProof(job, nowMs) {
  const postedMs = parseDateMs(job.postedAt);
  const firstSeenMs = parseDateMs(job.firstSeenAt);
  const sourceCreatedMs = parseDateMs(job.sourceCreatedAt);
  const sourceIsMature = sourceCreatedMs !== null && nowMs - sourceCreatedMs > 7 * 86400_000;
  const effectiveMs = postedMs ?? (sourceIsMature ? firstSeenMs : null);
  const repostTag = Number(job.repostCount || 0) > 0 ? ` · 🔁 Reposted` : "";

  if (!effectiveMs) {
    return { ageDays: null, isFresh: false, label: `Active (${formatAts(job.sourceKind)})${repostTag}` };
  }
  const ageMs = Math.max(0, nowMs - effectiveMs);
  const ageHours = Math.floor(ageMs / 3600_000);
  const ageDays = Math.floor(ageMs / 86400_000);
  const shortDate = new Date(effectiveMs).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC"
  });

  if (ageMs <= 48 * 3600_000) {
    const ago = ageHours < 24 ? `${Math.max(1, ageHours)}h ago` : "<2d ago";
    return { ageDays, isFresh: true, label: `🔥 ${ago} (${shortDate})${repostTag}` };
  }
  if (ageDays <= 14) {
    return { ageDays, isFresh: false, label: `${ageDays}d (${shortDate})${repostTag}` };
  }
  return { ageDays, isFresh: false, label: `⏳ ${ageDays}d · Refer first (${shortDate})${repostTag}` };
}

async function fetchAllActiveJobs() {
  const jobs = [];
  let page = 1;
  while (page && page <= 15) {
    const res = await fetch(`${SITE_ORIGIN}/api/jobs?limit=50&page=${page}`, {
      headers: { Accept: "application/json", "User-Agent": "India-Tech-Direct-Jobs-Updater/1.0" },
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`Failed fetching /api/jobs page ${page}: HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data.jobs)) jobs.push(...data.jobs);
    page = data.nextPage || null;
  }
  return jobs;
}

async function fetchCompanies() {
  const res = await fetch(`${SITE_ORIGIN}/api/companies`, {
    headers: { Accept: "application/json", "User-Agent": "India-Tech-Direct-Jobs-Updater/1.0" },
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) throw new Error(`Failed fetching /api/companies: HTTP ${res.status}`);
  return res.json();
}

function renderJobRow(job, nowMs) {
  const companyName = escapeMd(formatCompany(job.company));
  const slug = companySlug(job.company);
  const companyCell = slug ? `[${companyName}](${SITE_ORIGIN}/companies/${slug})` : companyName;
  const roleCell = `[${escapeMd(job.role)}](${SITE_ORIGIN}/browse/jobs/${job.id})`;
  const locCell = escapeMd(job.location || "India / Remote");
  const proof = formatAgeProof(job, nowMs);
  const prefillBadge = job.prefillSupported ? " · ✨ Prefill" : "";
  const toolsCell = `[Check Fit & Refer](${SITE_ORIGIN}/check?jobId=${job.id})${prefillBadge}`;
  const applyCell = `[Direct ATS ↗](${job.url})`;
  return `| ${companyCell} | ${roleCell} | ${locCell} | ${escapeMd(proof.label)} | ${toolsCell} | ${applyCell} |`;
}

async function main() {
  const nowMs = Date.now();
  const [jobs, compData] = await Promise.all([fetchAllActiveJobs(), fetchCompanies()]);
  const companies = Array.isArray(compData?.companies) ? compData.companies : [];

  const withProof = jobs.map((job) => ({ job, proof: formatAgeProof(job, nowMs) }));
  const firstWave = withProof.filter((x) => x.proof.isFresh);
  const last7Days = withProof.filter((x) => !x.proof.isFresh && x.proof.ageDays !== null && x.proof.ageDays <= 7);

  const updatedUtc = new Date(nowMs).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const lines = [
    "# 🇮🇳 India & Remote Tech Direct-ATS Jobs (2026)",
    "",
    "> **Live, direct-from-ATS software engineering, backend, platform, and product/analytics roles** polled directly from official **Greenhouse, Ashby, Lever, and SmartRecruiters** boards — sorted freshest first with verifiable ATS opening dates, repost tracking, and zero login walls.",
    "",
    `![Active Roles](https://img.shields.io/badge/Active_Roles-${jobs.length}-047857?style=flat-square) ` +
      `![First Wave <48h](https://img.shields.io/badge/First_Wave_%3C48h-${firstWave.length}-10b981?style=flat-square) ` +
      `![Direct ATS Companies](https://img.shields.io/badge/Direct_ATS_Companies-${companies.length}-0f766e?style=flat-square) ` +
      `![Cost](https://img.shields.io/badge/Free_Browser--Local_Tools-%240-1c1917?style=flat-square)`,
    "",
    `**Last synced:** ${updatedUtc} · Powered by **[RoleCircuit](${SITE_ORIGIN}/)**`,
    "",
    "### ⚡ Quick Links",
    `- 🔍 **[Browse Live Searchable Feed (Freshest First)](${SITE_ORIGIN}/)** — filter by company, \`<48h\` / \`7d\` / \`14d\` posting age, or Ashby prefill`,
    `- 🧪 **[Is This Job Worth Applying? (0-Signup Fit & Notice-Wall Scanner)](${SITE_ORIGIN}/check)** — paste *any* LinkedIn, Naukri, Instahyre, or ATS job link to separate 🔴 hard binary gates (60–90d notice wall, work auth, onsite city) from 🟡 soft wishlists, tailor \`.tex\`/\`.docx\` locally in your browser, and generate a 1-click \`r/developersIndia\`-ready referral packet`,
    `- 🏢 **[Direct-ATS Company Directory (${companies.length} Companies)](${SITE_ORIGIN}/companies)** — dedicated company pages + per-company RSS alerts`,
    `- 📡 **[Free Real-Time RSS Feed](${SITE_ORIGIN}/api/jobs/rss.xml)** — subscribe in Feedly, Inoreader, Slack, or Discord`,
    ""
  ];

  if (firstWave.length > 0) {
    lines.push(
      `## 🔥 First Wave Openings (<48h Verified ATS Date) — ${firstWave.length}`,
      "",
      "| Company | Role | Location | ATS Proof | Free Tools | Direct Apply |",
      "|---|---|---|---|---|---|",
      ...firstWave.map(({ job }) => renderJobRow(job, nowMs)),
      ""
    );
  }

  if (last7Days.length > 0) {
    lines.push(
      `## ⚡ Fresh Openings (Last 7 Days) — ${last7Days.length}`,
      "",
      "| Company | Role | Location | ATS Proof | Free Tools | Direct Apply |",
      "|---|---|---|---|---|---|",
      ...last7Days.map(({ job }) => renderJobRow(job, nowMs)),
      ""
    );
  }

  lines.push(
    `## 📋 All Active Direct-ATS Roles (${jobs.length})`,
    "",
    "| Company | Role | Location | ATS Proof | Free Tools | Direct Apply |",
    "|---|---|---|---|---|---|",
    ...jobs.map((job) => renderJobRow(job, nowMs)),
    ""
  );

  if (companies.length > 0) {
    lines.push(
      `## 🏢 Direct-ATS Company Directory (${companies.length} Companies)`,
      "",
      "| Company | Official ATS | Active Roles | <48h Fresh | Real-Time RSS |",
      "|---|---|---:|---:|---|",
      ...companies.map((c) => {
        const compUrl = `${SITE_ORIGIN}/companies/${c.slug}`;
        const rssUrl = `${SITE_ORIGIN}/api/jobs/rss.xml?company=${encodeURIComponent(c.name)}`;
        return `| [${escapeMd(c.displayName)}](${compUrl}) | ${formatAts(c.sourceKind)} | ${c.activeCount} | ${c.freshCount > 0 ? `🔥 ${c.freshCount}` : "0"} | [RSS 📡](${rssUrl}) |`;
      }),
      ""
    );
  }

  lines.push(
    "## 🛡️ How This Board Stays Accurate (Zero Scraped Aggregator Junk)",
    "",
    "1. **Direct Official ATS APIs Only:** Every listing comes straight from employer Greenhouse, Ashby, Lever, and SmartRecruiters endpoints — never recycled third-party aggregators.",
    "2. **Verifiable Timestamps, Zero Opaque \"Ghost Job\" Labels:** Uses true original open timestamps (e.g. Greenhouse `first_published`, Ashby `publishedAt`) and tracks ATS expiry revivals (`🔁 Reposted`) so you see raw facts instead of black-box guesses.",
    "3. **100% Privacy-First Browser-Local Tools:** Checking your `.tex`, `.docx`, or `.pdf` résumé match on [RoleCircuit `/check`](https://rolecircuit.pages.dev/check) runs entirely inside your browser — your résumé file is never uploaded to a server.",
    "",
    "---",
    "",
    "⭐ **Star this repo** if you want a clean bookmark for fresh direct-ATS roles in India & Remote, or subscribe to the [free RSS feed](https://rolecircuit.pages.dev/api/jobs/rss.xml)."
  );

  const readmePath = path.join(REPO_ROOT, "README.md");
  await fs.writeFile(readmePath, lines.join("\n") + "\n", "utf8");
  console.log(JSON.stringify({ ok: true, jobs: jobs.length, firstWave: firstWave.length, last7Days: last7Days.length, companies: companies.length, readmePath }));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
