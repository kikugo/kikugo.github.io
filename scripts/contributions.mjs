// Fetch the GitHub contribution calendar for the home page and write it to
// data/contributions.json. Run by .github/workflows/contributions.yml every
// night, so the page reads a static file and never holds a token.
//
//   GITHUB_TOKEN=... node scripts/contributions.mjs [--check]
//
// --check fetches and validates without writing (used on pull requests).
import { writeFile } from 'node:fs/promises';

const LOGIN = 'kikugo';
const OUT = new URL('../data/contributions.json', import.meta.url);
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error('GITHUB_TOKEN is not set');

const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'portfolio-contributions' },
  body: JSON.stringify({ query, variables: { login: LOGIN } }),
});
if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
const body = await res.json();
if (body.errors) throw new Error(JSON.stringify(body.errors));

const cal = body.data.user.contributionsCollection.contributionCalendar;
const days = cal.weeks.flatMap((w) => w.contributionDays);
if (days.length < 300) throw new Error(`only ${days.length} days returned`);

// Compact: the first date, then one count and one level per day in order.
const data = {
  total: cal.totalContributions,
  from: days[0].date,
  counts: days.map((d) => d.contributionCount),
  levels: days.map((d) => LEVEL[d.contributionLevel] ?? 0).join(''),
};

if (process.argv.includes('--check')) {
  console.log(`ok: ${data.total} contributions over ${days.length} days from ${data.from}`);
} else {
  await writeFile(OUT, JSON.stringify(data) + '\n');
  console.log(`wrote ${days.length} days, ${data.total} contributions`);
}
