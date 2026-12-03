// Week 5 · Day 3 · Shared dependencies on a struct, and one place that turns errors into responses.

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const DEPS = ['github.com/jackc/pgx/v5 v5.13.0'];

const SCHEMA = `
drop table if exists payments, bookings;
create table bookings (
    id bigserial primary key,
    guest varchar(255) not null,
    nights integer not null,
    total_cents bigint not null,
    status varchar(20) not null default 'pending',
    note varchar(255) null,
    created_at timestamp(0) without time zone null,
    updated_at timestamp(0) without time zone null
);
insert into bookings (guest, nights, total_cents, status) values
    ('Lina', 3, 45030, 'confirmed'),
    ('Omar', 7, 105070, 'pending');
`;

const get = path => ['-s', '-i', `http://127.0.0.1:8080${path}`];
const post = body => ['-s', '-i', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', body, 'http://127.0.0.1:8080/api/bookings'];

const ERRORS = go`package main

import (
	"encoding/json/v2"
	"errors"
	"log/slog"
	"net/http"
)

// errNotFound means the thing the request names does not exist: 404.
var errNotFound = errors.New("not found")

// validationError is a request with wrong values: 422, with Laravel's shape.
type validationError struct {
	Message string              ´json:"message"´
	Errors  map[string][]string ´json:"errors"´
}

func (e *validationError) Error() string {
	return e.Message
}

// apiFunc is a handler that returns an error instead of writing it.
type apiFunc func(w http.ResponseWriter, r *http.Request) error

// handle turns an apiFunc into an http.HandlerFunc. It is the one place that decides which error
// becomes which response, like Laravel's exception handler.
func (s *server) handle(fn apiFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		err := fn(w, r)
		if err == nil {
			return
		}
		var invalid *validationError
		switch {
		case errors.As(err, &invalid):
			writeJSON(w, http.StatusUnprocessableEntity, invalid)
		case errors.Is(err, errNotFound):
			writeJSON(w, http.StatusNotFound, map[string]string{"message": "Not Found"})
		default:
			// The details go to the log, never to the client: they can contain SQL and table names.
			s.logger.Error("request failed", "method", r.Method, "path", r.URL.Path, "err", err)
			writeJSON(w, http.StatusInternalServerError, map[string]string{"message": "Server Error"})
		}
	}
}

// writeJSON sends v as a JSON response with the given status.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.MarshalWrite(w, v, json.Deterministic(true)); err != nil {
		slog.Error("writing the response", "err", err)
	}
}`;

const BOOKINGS = go`package main

import (
	"database/sql"
	"encoding/json/v2"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

type Booking struct {
	ID         int64  ´json:"id"´
	Guest      string ´json:"guest"´
	Nights     int    ´json:"nights"´
	TotalCents int64  ´json:"total_cents"´
	Status     string ´json:"status"´
}

type storeRequest struct {
	Guest  string ´json:"guest"´
	Nights int    ´json:"nights"´
}

const nightlyCents = 12950

func (s *server) showBooking(w http.ResponseWriter, r *http.Request) error {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return errNotFound
	}
	var b Booking
	err = s.db.QueryRowContext(r.Context(), "select id, guest, nights, total_cents, status from bookings where id = $1", id).
		Scan(&b.ID, &b.Guest, &b.Nights, &b.TotalCents, &b.Status)
	if errors.Is(err, sql.ErrNoRows) {
		return errNotFound
	}
	if err != nil {
		return fmt.Errorf("reading booking %d: %w", id, err)
	}
	writeJSON(w, http.StatusOK, map[string]Booking{"data": b})
	return nil
}

func (s *server) storeBooking(w http.ResponseWriter, r *http.Request) error {
	var req storeRequest
	if err := json.UnmarshalRead(http.MaxBytesReader(w, r.Body, 64*1024), &req); err != nil {
		return &validationError{Message: "The request body is not valid JSON.", Errors: map[string][]string{}}
	}
	req.Guest = strings.TrimSpace(req.Guest)
	if req.Guest == "" || req.Nights < 1 || req.Nights > 28 {
		return &validationError{Message: "The given data was invalid.", Errors: map[string][]string{
			"booking": {"A booking needs a guest and 1 to 28 nights."},
		}}
	}

	b := Booking{Guest: req.Guest, Nights: req.Nights, TotalCents: int64(req.Nights) * nightlyCents, Status: "pending"}
	err := s.db.QueryRowContext(r.Context(),
		"insert into bookings (guest, nights, total_cents, created_at, updated_at) values ($1, $2, $3, now(), now()) returning id",
		b.Guest, b.Nights, b.TotalCents,
	).Scan(&b.ID)
	if err != nil {
		return fmt.Errorf("storing the booking: %w", err)
	}
	w.Header().Set("Location", fmt.Sprintf("/api/bookings/%d", b.ID))
	writeJSON(w, http.StatusCreated, map[string]Booking{"data": b})
	return nil
}`;

const MAIN = String.raw`package main

import (
	"context"
	"database/sql"
	"log/slog"
	"net/http"
	"os"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// server holds what every handler needs. It is built once in main.
type server struct {
	db     *sql.DB
	logger *slog.Logger
}

// routes is the routes/api.php of the service.
func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/bookings/{id}", s.handle(s.showBooking))
	mux.HandleFunc("POST /api/bookings", s.handle(s.storeBooking))
	return mux
}

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))

	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		logger.Error("opening the database", "err", err)
		os.Exit(1)
	}
	defer db.Close()
	db.SetMaxOpenConns(10)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		logger.Error("connecting to the database", "err", err)
		os.Exit(1)
	}

	s := &server{db: db, logger: logger}
	logger.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", s.routes()); err != nil {
		logger.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`;

const FILES = { 'main.go': MAIN, 'errors.go': ERRORS, 'bookings.go': BOOKINGS };
const file = (path, extra = {}) => {
  const files = { ...FILES };
  delete files[path];
  return { path: `bookings/${path}`, code: FILES[path], module: 'bookings', deps: DEPS, files, ...extra };
};

export default {
  description: 'Week 5, Day 3 of Go for PHP developers: handlers as methods on a server struct that holds the database pool and logger, request contexts, and one handle function that turns every error into the right status, like Laravel’s exception handler.',
  practiceTime: '60 min',
  intro: [
    'A real handler needs things: the database pool, a logger, an HTTP client, the config. Laravel’s service container injects them into controllers. Go has no container; the usual way is a `server` struct that holds them, built once in `main`, with the handlers as its methods.',
    'The second half is errors. Writing a 404 or a 500 at every `return` repeats the same lines everywhere and gets them wrong somewhere. Instead, handlers **return** an error, and one function decides the response, the way `bootstrap/app.php`’s exception handling does.',
  ],
  sections: [
    {
      title: 'The service',
      blocks: [
        {
          title: '1. A server struct, built once',
          text: [
            '`server` has the pool and the logger. `routes` registers its methods as handlers: `s.showBooking` is a **method value**, a function bound to `s`, so when the mux calls it, it runs with `s` as its receiver and has `s.db`.',
            'There is no global state: a test can build a `server` with a test database and a discarding logger, and call `routes()`.',
          ],
          ...file('main.go'),
          after: ['`db.SetMaxOpenConns(10)`: a server handles requests concurrently, and each in-flight query holds a connection, so the pool size is the limit on concurrent database work. Set it below the Postgres connection limit shared with Laravel.'],
        },
        {
          title: '2. Handlers that return errors',
          text: [
            'Each handler has the signature of `apiFunc`: it writes the success response itself, and returns an error for everything else. `errNotFound` for a missing booking, a `*validationError` for bad input ([the error-wrapping lesson](L#10)), and any other error wrapped with what was being done.',
            '`r.Context()` is the request’s context ([the context lesson](L#24)): it is cancelled when the client disconnects, so a query for a client who gave up stops too. Every database call in a handler takes it.',
          ],
          ...file('bookings.go'),
          after: ['The validation is shorter than in [the JSON lesson](L#30), to keep the focus here; the build day uses the full version.'],
        },
        {
          title: '3. One place for errors',
          text: [
            '`handle` adapts an `apiFunc` to an `http.HandlerFunc`, the type `HandleFunc` expects, by returning a closure ([the closures lesson](L#19)). The closure calls the handler and maps its error: validation to 422, not found to 404, everything else to 500.',
            'A 500 logs the real error with the method and path, and tells the client only `Server Error`. That is Laravel with `APP_DEBUG=false`: a stack trace or an SQL message in a response is a gift to an attacker.',
          ],
          ...file('errors.go', { db: SCHEMA, run: { serve: { port: 8080, requests: [get('/api/bookings/2'), get('/api/bookings/99'), post('{"guest": "Sara", "nights": 2}'), post('{"guest": "", "nights": 40}')] } } }),
          after: ['Four requests, four kinds of answer, and no handler wrote a single error response itself. The new booking got ID 3 and a `Location` header.'],
        },
        {
          title: '4. A 500, as the client and the log see it',
          text: ['The same service against a database where the `bookings` table is missing, as after a migration that failed half-way:'],
          ...file('errors.go', { hideCode: true, db: 'drop table if exists payments, bookings;', run: { serve: { port: 8080, requests: [get('/api/bookings/1')] } } }),
          after: ['The client gets two words; the log gets the method, the path and the full chain: what the handler was doing and Postgres’s own message, `relation "bookings" does not exist`. That is enough to find the cause without ever exposing it.'],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'bootstrap/app.php',
        lang: 'php',
        code: String.raw`<?php
->withExceptions(function (Exceptions $exceptions) {
    $exceptions->render(function (BookingNotFound $e) {
        return response()->json(['message' => 'Not Found'], 404);
    });
})

// app/Http/Controllers/BookingController.php
public function __construct(private readonly BookingRepository $bookings) {}   // injected`,
        after: [
          'The container builds controllers and injects what their constructors ask for; Go’s `main` builds the `server` by hand, in a few lines you can read. The exception handler maps exception classes to responses; `handle` maps error values and types. Both keep the controllers free of response-building for failures.',
          'The difference: a PHP exception can come from anywhere below the controller and still be caught. A Go error arrives at `handle` only if every function on the way returned it, which is what the `%w` wrapping of the last weeks was for.',
        ],
      },
    ],
  },
  practice: {
    summary: 'Learn Go with Tests: IO and sorting; one more error kind',
    text: ['Do [IO and sorting](https://quii.gitbook.io/learn-go-with-tests/build-an-application/io) in Learn Go with Tests: it moves its server’s store behind an interface, which is the next step after a `server` struct.'],
    blocks: [
      {
        title: 'Exercise: a conflict',
        text: ['Add `POST /api/bookings/{id}/confirm`, which sets `status` to `confirmed` only when it is `pending` (`update … where id = $1 and status = \'pending\'`). When no row changed, find out why: the booking does not exist (404), or it was not pending (409 Conflict with `{"message": "Only a pending booking can be confirmed."}`). Add an `errConflict` sentinel and its case in `handle`.'],
      },
    ],
  },
  next: 'Tomorrow: middleware, for what every request needs: logging, an API key check, timeouts and recovering from panics.',
};
