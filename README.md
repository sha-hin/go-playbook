# Go Playbook: Go in 6 weeks, for Laravel developers

**Live course:** https://sha-hin.github.io/go-playbook/

A free, day-by-day Go course for PHP and Laravel developers. Read and write Go, build real
command-line tools, and plug Go into a Laravel app two ways: a worker that processes what Laravel
queues, and a `net/http` service Laravel calls over HTTP. Then build the same service on Laravel Go.

- 6 weeks, 7 days each, 2 to 3 hours a day (Week 6: Laravel Go, the official framework, pinned to v0.1.1)
- Days 1–5 teach one small concept at a time, Day 6 builds the week's tool, Day 7 is the checkpoint
- Every idea compared with the PHP you already know
- Every program on the site is built with Go 1.27.4 and checked with `go vet` and staticcheck, and every
  compiler error and output on the site is exactly what the go command printed

By [Mohamed Shahin](https://sha-hin.github.io).

## The tools you build

| Week | Tool | What it shows |
| --- | --- | --- |
| 1–2 | `logstat` | A CLI that counts a laravel.log by level: streaming files, errors, flags, packages, tests |
| 3 | `csv2json` | 100K survey rows to JSON Lines, benchmarked against PHP |
| 4 | `laravel-go-worker` | Goroutines, context and Postgres, processing what Laravel queues |
| 5 | `laravel-go-service` | A `net/http` API with validation, errors, middleware, called with Laravel's `Http` |
| 6 | the service on Laravel Go | Routes, validation, models, queues and workflows, the Laravel way |

## Editing the course

- The plan (weeks, days, which are published): [`content/course.mjs`](content/course.mjs)
- Each day's text and code: [`content/lessons/<slug>.mjs`](content/lessons)
- The rules each day ends with: [`content/remember.mjs`](content/remember.mjs)
- How lessons are written: [`CLAUDE.md`](CLAUDE.md)

```bash
node build/fmt-go.mjs     # gofmt every Go block, in place
node build/check-go.mjs   # build, vet, staticcheck and run every block; records the real output
node build/build.mjs      # regenerates the pages, sitemap and 404 from the recorded output
```

`check-go.mjs` fails if a normal block does not build, is not gofmt-formatted, or upsets `go vet` or
staticcheck; if a block marked `broken` builds or fails with a different message; or if a program exits
with an unexpected code. `build.mjs` refuses to build a page whose code has no recorded result.

Requires Node 22, Go 1.27.4 and staticcheck (`go install honnef.co/go/tools/cmd/staticcheck@latest`).
From Week 4 on, the checker also needs:

- **Postgres** at `$CHECK_DATABASE_URL` (default `postgres://postgres@127.0.0.1:5432/nordic`); each block
  that uses it resets its own tables first. Week 5's integration tests also need an empty database
  `nordic_test` on the same server;
- **port 8000 free**: the checker starts `build/fixtures/api.mjs`, a small Laravel-style API, there;
- **PHP** for `php -l` on the Laravel code (it is syntax-checked, never executed).

Week 6 builds each block inside a copy of the Laravel Go v0.1.1 starter app in
[`build/fixtures/laravel-app`](build/fixtures/laravel-app) (see its `SOURCE.md`), with
`build/fixtures/laravel-app.env` as its `.env`. It also needs:

- **port 8080 free** for the app, and network access to `proxy.golang.org` the first time, to download
  `go.laravel.com` and its modules;
- a Postgres user that may **create databases**: the checker drops and creates the app's `laravel`
  database before each run, and the app's tests create `laravel_test_N` copies of it.

## License

MIT
