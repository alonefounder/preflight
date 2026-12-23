# Preflight

**Catch what your AI coding tool got almost right, before it ships.**

Preflight is a pre-ship checker for AI-generated projects. Paste a GitHub repo URL (or drop a zip or folder) and Preflight runs a fixed set of rule-based checks for the mistakes AI coding tools keep shipping:

- **Secrets in client code** — committed keys, tokens, JWTs and service-role keys in bundles that ship to every visitor
- **Database row-level security left off** — Supabase tables generated with no RLS policies, or clients created with the service-role key
- **Forms validated in the browser only** — POST endpoints that trust the request body
- **Leftover debug or admin routes** — admin/debug/test pages reachable with no auth check
- **XSS-prone rendering** — dangerouslySetInnerHTML / innerHTML / document.write sinks
- **Dynamic code execution** — eval() or new Function() on runtime input
- **Wide-open CORS** — wildcard origin combined with credentials
- **SQL built by string concatenation** — queries that interpolate values instead of binding parameters

Then it gives one plain-language verdict — **Ship**, **Fix first**, or **Do not ship** — a score out of 100, and every finding tied to the exact file and line with a suggested fix. It also keeps a **regression diff** against your last scan of the same project: anything that was safe before and is unsafe now gets flagged, catching the "fix one thing, break another" loop.

Everything runs client-side. No account, no server, no upload — your code never leaves your machine.

## Try it

**Live: https://alonefounder.github.io/preflight/**

Open `/check/`, paste `github.com/owner/repo` (public repos; fetched from the GitHub API right in your browser), or drop a zip/folder. Export the Markdown report or copy the badge for your README.

## Stack

Next.js (App Router, `output: 'export'`) deployed as a fully static site on GitHub Pages. Rule engine in plain JavaScript (regex + heuristic rules over the fetched file map). Zips unzipped with fflate. Reports generated as Markdown. Scan history and regression baselines in localStorage.

## Why

AI builders (Cursor, Replit Agent, Lovable, v0, Bolt) make shipping fast, but the output is often almost right: RLS left at permissive defaults, client-only validation, exposed secrets, regressions from fixes. Nobody owns the step between "the AI says it's done" and "I'm willing to deploy this." Preflight is that step, as a page that loads in two seconds and never sees your code.

## Notes

- Big repos may hit GitHub's anonymous API rate limit (60 requests/hour); the zip and folder inputs have no limit.
- Findings are heuristic and advisory: they catch known AI-typical mistake patterns, not every bug.

Built for the **JioCoder Hackathon January 2027** (free, online, judged on real usefulness).
