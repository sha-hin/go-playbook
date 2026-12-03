// Week 5 · Day 1 · net/http: ServeMux patterns, handlers, path and query values.

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const curl = (path, ...extra) => ['-s', '-i', ...extra, `http://127.0.0.1:8080${path}`];

const BOOKINGS = go`type Booking struct {
	ID     int64  ´json:"id"´
	Guest  string ´json:"guest"´
	Nights int    ´json:"nights"´
	Status string ´json:"status"´
}

var bookings = []Booking{
	{ID: 5521, Guest: "Lina", Nights: 3, Status: "confirmed"},
	{ID: 5522, Guest: "Omar", Nights: 7, Status: "pending"},
	{ID: 5523, Guest: "Sara", Nights: 2, Status: "pending"},
}`;

const WRITE_JSON = String.raw`// writeJSON sends v as a JSON response with the given status.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.MarshalWrite(w, v); err != nil {
		slog.Error("writing the response", "err", err)
	}
}`;

export default {
  description: 'Week 5, Day 1 of Go for PHP developers: an HTTP server with only the standard library: http.ServeMux patterns with methods and {id} wildcards, handlers, PathValue, query strings, JSON responses, and the 404 and 405 the mux sends for you.',
  practiceTime: '60 min',
  intro: [
    'A Laravel app needs PHP-FPM and nginx in front of it to answer HTTP. A Go program **is** the server: `net/http` in the standard library listens on a port, parses requests and runs your functions, with no framework, and is fast enough for production as it is.',
    'Since Go 1.22 its router, `http.ServeMux`, understands methods and wildcards in route patterns, so `GET /api/bookings/{id}` works the way a `routes/api.php` line does. Today: a server, routes, handlers, path and query values, and JSON responses.',
  ],
  sections: [
    {
      title: 'A server',
      blocks: [
        {
          title: '1. One route, one handler',
          text: [
            'A **handler** is a function with the signature `func(w http.ResponseWriter, r *http.Request)`: `r` is the request, and whatever you write to `w` is the response. `mux.HandleFunc(pattern, handler)` registers it, and `http.ListenAndServe` serves the mux on a port.',
          ],
          path: 'main.go',
          code: String.raw`package main

import (
	"fmt"
	"log/slog"
	"net/http"
	"os"
)

func health(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok")
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", health)

	slog.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", mux); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`,
          run: { serve: { port: 8080, requests: [curl('/api/health'), curl('/api/health', '-X', 'POST'), curl('/api/nothing')] } },
          after: [
            '`curl -i` shows the status line and the headers. Three requests, three answers, and you wrote only the first: a `POST` to a `GET` route gets **405 Method Not Allowed** with an `Allow` header, and a path no route matches gets **404**. Go sets `Content-Type` from the first bytes when you do not.',
            '`ListenAndServe` runs until the program stops, handling each request in its own goroutine ([the goroutines lesson](L#22)). It returns only on an error, such as the port being taken, which is why its error is logged and fatal. [The shutdown lesson](L#33) stops it cleanly instead of with Ctrl-C.',
          ],
        },
      ],
    },
    {
      title: 'Routes',
      blocks: [
        {
          title: '2. A wildcard: {id} and PathValue',
          text: ['`{id}` in a pattern matches one segment of the path; `r.PathValue("id")` returns it as a string. Converting it to a number, and saying what happens when it is not one, is your job.'],
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"log/slog"
	"net/http"
	"os"
	"strconv"
)

${BOOKINGS}

${WRITE_JSON}

func showBooking(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"message": "Not Found"})
		return
	}
	for _, b := range bookings {
		if b.ID == id {
			writeJSON(w, http.StatusOK, map[string]Booking{"data": b})
			return
		}
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"message": "No booking " + strconv.FormatInt(id, 10)})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/bookings/{id}", showBooking)

	slog.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", mux); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`,
          run: { serve: { port: 8080, requests: [curl('/api/bookings/5522'), curl('/api/bookings/9999'), curl('/api/bookings/abc')] } },
          after: [
            '`strconv.ParseInt(text, 10, 64)` parses a base-10 number into an `int64`, the type of a Laravel `id()`. A non-number is answered like a route that does not exist, the same as Laravel’s `->whereNumber(\'id\')`.',
            '`writeJSON` sets the header **before** `WriteHeader`: once the status line is sent, headers can no longer change. Its error is only logged, because by then the status has gone out and there is no way to tell the client anything else. The response is `{"data": …}`, the shape of a Laravel API resource.',
          ],
        },
        {
          title: '3. The query string',
          text: ['`r.URL.Query()` parses `?status=pending&per_page=2` into a map of values; `.Get(name)` returns the first value, or `""` when it is missing.'],
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"log/slog"
	"net/http"
	"os"
)

${BOOKINGS}

${WRITE_JSON}

func listBookings(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")

	matching := []Booking{}
	for _, b := range bookings {
		if status == "" || b.Status == status {
			matching = append(matching, b)
		}
	}
	writeJSON(w, http.StatusOK, map[string][]Booking{"data": matching})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/bookings", listBookings)

	slog.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", mux); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`,
          run: { serve: { port: 8080, requests: [curl('/api/bookings?status=pending'), curl('/api/bookings?status=cancelled')] } },
          after: ['`matching := []Booking{}` starts as an empty slice. With v2 a nil slice would also be written as `[]`, but saying it in the code makes the intent visible to the next reader.'],
        },
        {
          title: '4. How patterns match',
          table: [
            ['Pattern', 'Matches', 'Laravel'],
            ['`GET /api/bookings`', 'exactly that path, `GET` and `HEAD`', '`Route::get(\'/api/bookings\', …)`'],
            ['`POST /api/bookings`', 'exactly that path, `POST` only', '`Route::post(…)`'],
            ['`GET /api/bookings/{id}`', 'one segment: `/api/bookings/5522`, not `/api/bookings/5522/payments`', '`{id}`'],
            ['`GET /files/{path...}`', 'everything after `/files/`, slashes included', '`{path}` with `->where(\'path\', \'.*\')`'],
            ['`GET /{$}`', 'only `/`', '`Route::get(\'/\', …)`'],
            ['`/static/`', 'every path that starts with `/static/`, any method', 'a prefix group'],
          ],
          after: [
            'When two patterns match the same request, the more specific one wins, whatever the order you registered them in: `GET /api/bookings/latest` beats `GET /api/bookings/{id}` for that path. Two patterns that are equally specific for some path are a mistake, and `HandleFunc` panics at startup to tell you, before the server ever runs.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'routes/api.php',
        lang: 'php',
        code: String.raw`<?php
use App\Http\Controllers\BookingController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => 'ok');
Route::get('/bookings', [BookingController::class, 'index']);
Route::get('/bookings/{id}', [BookingController::class, 'show'])->whereNumber('id');`,
        after: [
          'The routes read almost the same. What Laravel adds around them, Go leaves to you: the response is not built from a return value but written to `w`, a missing model does not throw `ModelNotFoundException`, and nothing converts `{id}` to an `int`.',
          'The other half is the process. PHP-FPM starts a fresh PHP for each request and forgets everything after it; the Go server is one long-running process, so a package-level variable like `bookings` lives as long as the server, and every request goroutine sees the same one. That is a feature for caches and connection pools, and a data race waiting to happen for anything a handler changes.',
        ],
      },
    ],
  },
  practice: {
    summary: 'Learn Go with Tests: HTTP Server; one more route',
    text: ['Do [HTTP Server](https://quii.gitbook.io/learn-go-with-tests/build-an-application/http-server) in Learn Go with Tests, the first chapter of its “Build an application” part. It builds a server test-first; [the tests lesson](L#33) of this week does the same with `httptest`.'],
    blocks: [
      {
        title: 'Exercise: a booking’s nights',
        text: ['Add `GET /api/bookings/{id}/nights`, which answers `{"data": {"id": 5522, "nights": 7}}`. Move the lookup into a function `findBooking(id int64) (Booking, bool)` used by both handlers. Check that `/api/bookings/5522/nights` does not reach `showBooking`, and that `POST` to it is a 405.'],
      },
    ],
  },
  next: 'Tomorrow: JSON request bodies, validated like a Form Request, with a Laravel-shaped 422.',
};
