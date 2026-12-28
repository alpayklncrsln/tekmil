**English** | [Türkçe](README.tr.md) | [Wiki](https://github.com/alpayklncrsln/tekmil/wiki/Home#english)

# Tekmil

**An MCP server that lets AI agents finish web jobs in a real browser in one go.**

> **Tekmil** is Turkish for the short report that says a job is done. The agent gives the job, the browser does it and reports back.

AI agents usually drive a browser one step at a time: read the page, press a button, read the page again. With Tekmil the agent looks at an unknown page once, then sends all the steps as one list. The browser runs them by itself and returns a single short report.

```json
[
  { "goto": "https://example.com/contact" },
  { "fill": { "Name": "Ada", "Subject": "Support", "I agree": true } },
  { "submit": { "on": { "button": "Send" }, "result": "answer" } }
]
```

It works with AI tools that support MCP, on your own computer, in Chrome, Edge, Brave or Firefox. It does not use Playwright; it talks to the browser directly. The project is still under development and has been measured on Windows 11 only.

![The live view: the page on the left, the steps and their durations on the right](docs/images/live-view.png)

*The live view during a job. The token figure in the panel is only an estimate; in the latest race the measured difference from Playwright MCP was 6 percent.*

## How is it different from Playwright MCP?

- **One list instead of single steps.** The agent does not have to come back after every click. If something does not fit, Tekmil stops, says why and shows the page, and the agent sends only the remaining steps.
- **You can step in.** You watch the job live, pause it, block a step or click on the page yourself.
- **The measured gain is modest.** In my latest race of 12 jobs, run three times with Claude Sonnet, both got every job right. Tekmil used 25 percent less text and 6 percent fewer tokens. [All results](#test-results), including where Tekmil was slower, are below.

## What can it do?

**Web jobs**
- Fills in forms, signs in, uploads and downloads files, drags and drops.
- Collects lists and tables page by page and saves them as CSV and JSON.
- Repeats a job for every row of a CSV or Excel file.
- Searches inside PDFs and checks citations against Crossref.

**Live view**
- Shows the browser live in a side panel.
- You can pause the job, block a step or click on the page yourself.
- When a value is missing it does not make one up; it stops and asks.
- Before it presses a payment button it shows the amount and waits for your approval.

**Testing**
- Tries phone and tablet screens, slow networks, being offline and fake server answers.
- Checks accessibility, loading speed, visual changes and broken links.
- Reports page errors with the step they appeared in and the source line.
- Repeats a saved job without an AI: one command, once or for every row of a file. You choose which saved jobs may run, ask first or never run.
- Runs saved jobs at set times, sends a notification, and records a video when you ask for one.
- Mends a saved job when a button or field was only renamed.
- Writes HTML and JUnit reports from the command line.

**Limits**
- It does not try to get past bot protection or CAPTCHAs. It stops there and says why.
- Firefox support is new and has gaps, such as `script` steps, touch gestures and slow networks. The extension for your own Firefox profile is experimental and must be loaded again each time Firefox starts. Safari is not supported. See the [full list](https://github.com/alpayklncrsln/tekmil/wiki/Limits).
- The race and stability results below were measured on Windows 11 only. Expect rough edges on macOS and Linux.
- On numbers that count up it may read a value in between. Before reading an important number, `wait` for the final result.
- Connecting to your own Chrome or Brave profile through the extension is still experimental. From its button you can [record a job and run saved ones](https://github.com/alpayklncrsln/tekmil/wiki/Installation#english); the Firefox extension cannot do that yet.

Setup, settings, examples and common problems are explained in the [wiki](https://github.com/alpayklncrsln/tekmil/wiki/Home#english). Every single step is in the [guide](docs/KILAVUZ.md), and the features with their tests are in the [roadmap](ROADMAP.md). These two are in Turkish for now.

## Installation

You need Node.js 22 or later, and Chrome, Edge, Brave or Firefox. Tekmil uses your default browser unless you choose another one.

```
npx -y https://github.com/alpayklncrsln/tekmil/releases/latest/download/tekmil.tgz setup
```

This installs Tekmil into `~/.tekmil/app` introduces it to your browsers and adds it to Claude Code if you use it. For another AI tool it prints the settings to paste. Run the same command again to update.

To build it from source instead:

```
git clone https://github.com/alpayklncrsln/tekmil.git
cd tekmil
npm install
npm run build
```

With pnpm, `pnpm import` first takes the tested versions over from `package-lock.json`:

```
pnpm import
pnpm install --frozen-lockfile
pnpm run build
```

If you built it yourself, add it to the MCP settings of your AI tool:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<folder>/dist/src/main.js"] }
  }
}
```

Write the folder with forward slashes on Windows too, for example `C:/Users/ada/tekmil/dist/src/main.js`.

The live view is in Turkish by default. For English, write `{ "timeline": { "language": "en" } }` into `~/.tekmil/config.json`.

Now you can ask your agent for a job in plain words: *"Collect the products on this site with their prices into a table."*

## Test results

> **These results come from my own tests.** I develop Tekmil and I also ran the tests; no independent party has verified them. Your results may differ, which is why [sharing yours](#try-it-and-share-your-result) is so valuable to me.

I compared Tekmil with Playwright MCP (0.0.88) and agent-browser (0.45.1).

### Latest race: 12 unseen jobs, three trials each

The site and the answer key were prepared by a separate agent that did not know which tools would compete. Five jobs were about searching and calculating, seven about filling in and saving forms. All three tools were used by Claude Sonnet.

| Median (lowest – highest) | Tekmil | Playwright MCP | agent-browser |
| --- | --- | --- | --- |
| Correct jobs | 36/36 | 36/36 | 36/36 |
| Text, with the tool description (characters) | **97,128** (96,419 – 99,121) | 129,407 (121,434 – 130,108) | 213,633 (203,716 – 225,869) |
| Total tokens of the agent | **140,657** (136,623 – 141,903) | 149,556 (144,667 – 154,062) | 150,838 (149,844 – 159,731) |
| Time spent in the tool | 157 s (142 – 161) | 176 s (164 – 191) | **137 s** (119 – 206) |
| Total time of the job, with the agent | **439 s** (402 – 467) | 468 s (411 – 473) | 553 s (500 – 681) |

- All three are equal in correctness. None of them sent an extra form.
- Tekmil used 25 percent less text and 6 percent fewer tokens than Playwright, and its tool time was 11 percent shorter.
- **agent-browser spent less time in the tool than Tekmil.** The agent sent it about ten times as many commands, and the whole job took longer.
- Three trials is a small number and only one model was used.
- The race showed six weaknesses in Tekmil, all fixed afterwards. The table is from the version before those fixes.

### Earlier races

- **30 jobs, three models:** Tekmil had its agent read and write the least text with all three models, but it was never the fastest tool. With Claude Opus, Playwright was better in correctness, tokens and time.
- **10 reading jobs on open practice sites:** 30/30 correct for both Tekmil and Playwright. Tekmil's median was lower in text, tokens and time; the token difference was only 2–3 percent.
- **Price research on real sites:** the answers were the same, the tokens about equal, and Tekmil took 79 seconds against 90.

The full tables and how everything was measured are in the [Turkish README](README.tr.md#test-sonuçları).

### Stability

394 automatic tests check Tekmil's own code. Run them with `npm test`.

`npm run stability` tries 12 difficult page patterns ten times under each of six conditions. The patterns include endless scrolling, late cookie notices, confirmation windows, unnamed buttons and rows that are redrawn all the time. There are 120 attempts per condition:

| Condition | Correct | Said it could not | Wrong |
| --- | --- | --- | --- |
| Normal | 120 | 0 | 0 |
| Slow answers | 120 | 0 | 0 |
| Dropped connections | 118 | 2 | 0 |
| Empty answers | 92 | 28 | 0 |
| "Too many requests" errors | 91 | 29 | 0 |
| Answers cut off halfway | 82 | 38 | 0 |

- "Said it could not": the job stopped, or the report said that something was missing. In these conditions the site deliberately fails to answer.
- This is measured on a local practice site without an AI. It does not mean zero errors on real sites.

## Try it and share your result

One person's tests are not enough. Try Tekmil on your own work and tell me what happened. **Failures help me at least as much as successes**, because they show what to fix.

Write your results, bugs, questions and ideas in [Issues](https://github.com/alpayklncrsln/tekmil/issues/new/choose); there is a ready form for test results. English and Turkish are both welcome. Remove passwords, personal details and private addresses first, and check your screenshots too.

To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). You may use, change and distribute it as long as you keep the license text and the copyright line.
