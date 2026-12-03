# Source of this skeleton

`laravel-app/` is the Laravel Go starter application, exactly as tagged:

- repository: https://github.com/laravel/go
- tag: v0.1.1 (commit 37f23314e35af2cbd8ee928cb2bb922aaa2207ce, 3 Dec 2026)
- requires go.laravel.com v0.1.1 (https://github.com/laravel/go-framework, tag v0.1.1)

Only `.git` was left out. `laravel new --go` downloads this same starter, then writes `.env` from
`.env.example` with a new `APP_KEY`, installs the npm packages and compiles the app.

`../laravel-app.env` is the `.env` the checker copies in. It is `.env.example` with three changes:

- `APP_KEY` set by `./app key:generate` (a key for this local check only, never used anywhere else);
- `APP_URL=http://127.0.0.1:8080`;
- `SERVER_PORT=8080`, because port 8000 is taken by the course's stand-in PHP Laravel API
  (`api.mjs`), which the Week 6 lessons still call.

The checker (`build/check-go.mjs`, blocks with `app: true`) copies this folder to
`/tmp/go-playbook/app`, writes the lesson's files over it, and builds it with `go build -o app .`.
