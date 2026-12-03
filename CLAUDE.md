# CLAUDE.md: writing Go Playbook lessons

## The course
- Follows the 6-week plan in `content/course.mjs` (Week 6: Laravel Go): Days 1–5 teach, Day 6 builds the
  week's tool, Day 7 is the checkpoint. Do not add, drop or reorder days or topics without asking the author first.
- The reader is a PHP / Laravel developer who has never written Go. Goal: read and write Go, build tools,
  and connect Go to Laravel. It is a side skill, not a career switch: no `unsafe`, no `reflect`, no cgo,
  no code generation by hand.
- Time budget: 2–3 hours a day including A Tour of Go and Learn Go with Tests. A lesson page reads in 10–25 min.
- Same design and build as Rust Playbook (sha-hin/rust-playbook). The two courses are independent: never
  assume the reader knows Rust, and do not compare with Rust.

- The structure may change: the author may turn each week into a “Day” whose seven pages are called
  “Lesson”, as in Pattern Playbook. Do not restructure until asked, but write so that change is cheap:
  refer to earlier material by topic with a link (`[the slices lesson](L#04)`), not as “Day 4” or
  “yesterday”; keep “Tomorrow:” to the `next` line only; never call a page the last or final one.

## One small concept at a time
- Each numbered section teaches one idea. Never introduce two new ideas in the same example. If an example
  needs something not taught yet, either teach it first in its own section or pick another example.
- A Week's lessons only use what that Week and earlier ones taught. A later topic may be named in one
  sentence ("Week 2 covers this") and used in its simplest form only when unavoidable.
- Direct explanation, then a small complete program, then what it printed. No quiz-style back-and-forth.
- Every lesson has "Coming from PHP": the same idea in PHP, and the honest difference.

## Code
- Every Go block is a complete program (`package main` with `func main`), a complete file of a module
  (`files` holds the others), or `fragment: true` when it is a piece of a file, and then its path says so,
  e.g. `main.go (part of)`.
- Production quality even when small: every error checked, never `_ =` an error without a reason in the
  text, no `panic` outside a lesson that explains why, errors on stderr with non-zero exit codes in tools,
  names that say what they hold.
- The site's code is exactly `gofmt` output (run `node build/fmt-go.mjs`), and clean under `go vet` and
  `staticcheck`. A block may knowingly upset them only with `lint: ['SA4006']`, and the lesson then shows
  and explains it.
- `broken: true` + `expect: 'declared and not used'` for code the compiler rejects. The error shown is the
  go command's real output; never write compiler output by hand. Program output comes from `run`, also
  recorded, never typed.
- `go run` turns a non-zero exit into "exit status N" and exits 1 itself: a tool whose exit code matters
  is run with `run: { binary: true }` (built first, then `./<module>`), and the text says how it was built.
- Prefer errors with one clear message. If an example's error drags in pages of noise, change the example.
- Build-day tools are followed across lessons with `module: '<name>'`; a file shown again is shown whole
  with its changes marked automatically.
- Third-party modules only where the standard library has no answer (pgx for Postgres, errgroup), pinned
  in `deps` to an exact version that was checked.

## Examples and tone
- Examples come from a Laravel developer's world: logs, bookings, queues, survey rows, HTTP calls.
- A build day opens with a realistic request from a teammate (`task`), with a believable need.
- Short sentences, plain words, no filler, no motivational wrap-ups. Facts about tools (versions, module
  APIs, Tour pages, Learn Go with Tests chapters) are checked against the real thing before they are written.

## Toolchain
- The whole site is checked on Go 1.27.4 (`check-go.mjs` refuses any other version) with staticcheck
  2026.2.2. After a toolchain update, change `GO_VERSION`, run `node build/check-go.mjs --all` and review
  what changed.
- Week 6 is pinned to Laravel Go v0.1.1 (`go.laravel.com` v0.1.1). Never write a Laravel Go API from
  memory: check it in the framework's source or its docs first.
