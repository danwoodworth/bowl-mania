# Bowl Mania family tracker

A small site for our ESPN Capital One Bowl Mania group: standings, win odds, what everyone needs, and a Hall of Shame.

- **Data:** a Node script pulls the group, everyone's picks, scores, and Vegas lines from ESPN.
- **Math:** win odds come from Monte Carlo simulation (50,000 seasons), switching to exact enumeration of every outcome once 20 or fewer games are left.
- **Site:** Vite + React, rebuilt with fresh data and published to GitHub Pages by a GitHub Action every 15 minutes during bowl season.

No server, no database. The data lives in `data/` as JSON, committed to the repo.

## Setup

```sh
npm install
npm run update     # fetch from ESPN + analyze -> data/*.json
npm run dev        # site at http://localhost:5173
npm test
```

### Hosting (GitHub Pages)

1. Push this repo to GitHub. Free GitHub Pages needs a **public** repo, so family names and picks will be visible to anyone who finds it.
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. **Actions → Update data and deploy → Run workflow** for the first deploy. After that it runs on its own every 15 minutes in December and January, and on every push to `main`.

If ESPN breaks something, the workflow fails and GitHub emails you. The site keeps showing the last good data.

## Updating for next season

Edit `config.json`:

```json
{
  "season": 2027,
  "challengeKey": "college-football-bowl-mania-2027",
  "groupId": "<new group id>",
  "pointsPerGame": 10,
  "playoffPicks": "bracket",
  "nicknames": {}
}
```

- **groupId**: the `groupId=` value in your group's invite/sharer URL, or the UUID in the group page URL.
- **challengeKey**: ESPN's name for the contest. To find it, open `https://gambit-api.fantasy.espn.com/apis/v1/challenges?platform=chui` and search for "bowl-mania". The live one has `"state":"LIVE"`.
- Delete `data/history.json` and `data/lines.json` (they're per season), then run `npm run update` **before the first game kicks off**. ESPN drops the betting lines once a game ends, so the upset awards only work for games whose odds were saved beforehand.
- **nicknames**: optional, e.g. `{ "Todd's 1st Entry": "Uncle Todd" }`. Otherwise "Daniel's 1st Entry" shows as "Daniel".
- **playoffPicks**: how ESPN scores picks on undecided playoff slots like "Rose Bowl Winner". `bracket` means the pick is the team you advanced; `slot` means whoever fills the slot. The analyze step compares our scores to ESPN's and prints a warning (suggesting the other setting) if they don't match.

## How it works

| File | What it does |
| --- | --- |
| `scripts/espn.js` | **All ESPN requests.** These endpoints are unofficial; if ESPN changes them, fix this file. |
| `scripts/fetch-data.js` | Pulls the contest, group, picks, scores, and lines into `data/bowlmania.json` (raw responses go to `data/raw/` for debugging). |
| `scripts/analyze.js` | Runs the math and awards and writes `data/analysis.json`. Keeps `data/history.json` (win odds after each game) and `data/lines.json` (pre-kickoff odds). |
| `lib/probability.js` | Moneyline → win probability (bookmaker's cut removed); spread fallback; 50/50 with no line. |
| `lib/model.js` | Builds the playoff bracket links and works out what each pick means. |
| `lib/engine.js` | Exact enumeration / Monte Carlo, tiebreakers, elimination check. |
| `lib/awards.js` | Hall of Shame / Bragging Rights and their blurbs. |
| `src/` | The React site. It bundles `data/analysis.json` at build time. |

ESPN endpoints used:

- Contest and games: `gambit-api.fantasy.espn.com/apis/v1/challenges/{challengeKey}?platform=chui&view=chui_default`
- Group and entries: `.../challenges/{challengeKey}/groups/{groupId}?platform=chui&view=chui_default_group`. Returns up to 50 entries.
- One entry's picks: `.../challenges/{challengeKey}/entries/{entryId}?platform=chui&view=chui_default`. Picks are hidden until the contest locks.
- Scores and lines: `site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates={season}&seasontype=3&week=1`

### Testing with fake data

```sh
npm run test-data -- 30 8          # 8 fake entries, first 30 games played
npm run analyze -- data/test
npm run dev:test                   # site with the fake data
```

The tie-breaker is the national championship total points. Until that game is played, ties are split by how likely each guess is to end up closest, using the game's over/under.
