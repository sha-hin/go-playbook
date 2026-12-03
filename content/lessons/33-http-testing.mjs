// Week 5 · Day 5 · httptest for handlers and clients, server timeouts, graceful shutdown.

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const ROUTES = String.raw`package main

import (
	"crypto/subtle"
	"fmt"
	"net/http"
	"strings"
)

// routes is the whole HTTP surface of the service, so tests and main use the same one.
func routes(apiKey string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})
	mux.Handle("GET /api/bookings/{id}", requireAPIKey(apiKey, http.HandlerFunc(showBooking)))
	return mux
}

func showBooking(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, "{\"data\":{\"id\":%s,\"guest\":\"Omar\"}}\n", r.PathValue("id"))
}

// requireAPIKey answers 401 unless the request carries "Authorization: Bearer <key>".
func requireAPIKey(key string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		given, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || subtle.ConstantTimeCompare([]byte(given), []byte(key)) != 1 {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			fmt.Fprintln(w, "{\"message\":\"Unauthenticated.\"}")
			return
		}
		next.ServeHTTP(w, r)
	})
}`;

const ROUTES_TEST = String.raw`package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const testKey = "test-key-0123456789abcdef"

func TestRoutes(t *testing.T) {
	handler := routes(testKey)

	tests := []struct {
		name       string
		method     string
		path       string
		auth       string
		wantStatus int
		wantBody   string
	}{
		{name: "health is public", method: "GET", path: "/api/health", wantStatus: 200, wantBody: "ok"},
		{name: "a booking needs the key", method: "GET", path: "/api/bookings/5522", wantStatus: 401, wantBody: "Unauthenticated."},
		{name: "a wrong key", method: "GET", path: "/api/bookings/5522", auth: "Bearer nope", wantStatus: 401},
		{name: "the right key", method: "GET", path: "/api/bookings/5522", auth: "Bearer " + testKey, wantStatus: 200, wantBody: ´"id":5522´},
		{name: "a POST is not allowed", method: "POST", path: "/api/health", wantStatus: 405},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, nil)
			if tt.auth != "" {
				req.Header.Set("Authorization", tt.auth)
			}
			rec := httptest.NewRecorder()

			handler.ServeHTTP(rec, req)

			if rec.Code != tt.wantStatus {
				t.Errorf("%s %s = %d, want %d", tt.method, tt.path, rec.Code, tt.wantStatus)
			}
			if !strings.Contains(rec.Body.String(), tt.wantBody) {
				t.Errorf("body = %q, want it to contain %q", rec.Body.String(), tt.wantBody)
			}
			if rec.Code == http.StatusUnauthorized && rec.Header().Get("Content-Type") != "application/json" {
				t.Errorf("a 401 must be JSON, got %q", rec.Header().Get("Content-Type"))
			}
		})
	}
}`.replaceAll('´', '`');

const CLIENT = go`package main

import (
	"context"
	"encoding/json/v2"
	"fmt"
	"net/http"
)

type Booking struct {
	ID    int    ´json:"id"´
	Guest string ´json:"guest"´
}

// fetchBooking asks the bookings API at baseURL for one booking.
func fetchBooking(ctx context.Context, client *http.Client, baseURL string, id int) (Booking, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/api/bookings/%d", baseURL, id), nil)
	if err != nil {
		return Booking{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return Booking{}, fmt.Errorf("fetching booking %d: %w", id, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Booking{}, fmt.Errorf("fetching booking %d: status %d", id, resp.StatusCode)
	}
	var body struct {
		Data Booking ´json:"data"´
	}
	if err := json.UnmarshalRead(resp.Body, &body); err != nil {
		return Booking{}, fmt.Errorf("decoding booking %d: %w", id, err)
	}
	return body.Data, nil
}`;

const CLIENT_TEST = String.raw`package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFetchBooking(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/bookings/5522":
			fmt.Fprintln(w, ` + '`{"data": {"id": 5522, "guest": "Omar"}}`' + String.raw`)
		case "/api/bookings/500":
			w.WriteHeader(http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer api.Close()

	got, err := fetchBooking(context.Background(), api.Client(), api.URL, 5522)
	if err != nil {
		t.Fatalf("fetchBooking returned an error: %v", err)
	}
	if want := (Booking{ID: 5522, Guest: "Omar"}); got != want {
		t.Errorf("fetchBooking = %+v, want %+v", got, want)
	}

	for _, id := range []int{404, 500} {
		if _, err := fetchBooking(context.Background(), api.Client(), api.URL, id); err == nil {
			t.Errorf("fetchBooking(%d) returned no error", id)
		}
	}
}`;

const MAIN_SHUTDOWN = String.raw`package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	apiKey := os.Getenv("SERVICE_API_KEY")
	if len(apiKey) < 20 {
		logger.Error("SERVICE_API_KEY must be set, at least 20 characters")
		os.Exit(1)
	}

	srv := &http.Server{
		Addr:              ":8080",
		Handler:           routes(apiKey),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// ctx ends on Ctrl-C (SIGINT) or on SIGTERM, the signal Docker, systemd and Forge send to stop.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	serveErr := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", srv.Addr)
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		logger.Error("server stopped", "err", err)
		os.Exit(1)
	case <-ctx.Done():
	}

	// Stop accepting new connections, and give the requests in flight 25 seconds to finish.
	logger.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("shutdown did not finish", "err", err)
		os.Exit(1)
	}
	if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
		logger.Error("server stopped", "err", err)
		os.Exit(1)
	}
	logger.Info("stopped cleanly")
}`;

const FILES = { 'routes.go': ROUTES, 'routes_test.go': ROUTES_TEST, 'client.go': CLIENT, 'client_test.go': CLIENT_TEST, 'main.go': MAIN_SHUTDOWN };
const file = (path, extra = {}) => {
  const files = { ...FILES };
  delete files[path];
  return { path: `service/${path}`, code: FILES[path], module: 'service', files, ...extra };
};

export default {
  description: 'Week 5, Day 5 of Go for PHP developers: test handlers with httptest.NewRecorder and table tests, test HTTP client code against httptest.NewServer instead of Http::fake, set server timeouts, and shut down gracefully on SIGTERM with signal.NotifyContext and Server.Shutdown.',
  practiceTime: '75 min',
  intro: [
    'Laravel’s `$this->getJson(\'/api/bookings/1\')` runs a request through the app without a server. Go’s `net/http/httptest` does the same with two pieces: a fake request, and a recorder that collects what the handler wrote. Because a handler is just a function, there is nothing to boot.',
    'Then two things a service needs before production: timeouts on the server itself, and a shutdown that lets requests in flight finish when a deploy stops the process.',
  ],
  sections: [
    {
      title: 'Testing handlers',
      blocks: [
        {
          title: '1. The code under test',
          text: ['The routes and the API key middleware of [the middleware lesson](L#32), with one change: the whole mux comes from a `routes(apiKey)` function, so `main` and the tests build exactly the same handler.'],
          ...file('routes.go'),
        },
        {
          title: '2. httptest.NewRecorder',
          text: [
            '`httptest.NewRequest(method, path, body)` builds a request as the server would receive it. `httptest.NewRecorder()` is an `http.ResponseWriter` that keeps everything: `rec.Code`, `rec.Header()` and `rec.Body`. Call the handler’s `ServeHTTP` with both, then check the recorder.',
            'The test is a table ([the tests lesson](L#12)): each case is a request and what must come back. It runs the real mux, so the 405 is tested too, and the middleware with every kind of key.',
          ],
          ...file('routes_test.go', { test: { args: ['-run', 'TestRoutes', '-v'] } }),
          after: ['No port, no network, no server: each case runs in microseconds. It is Laravel’s HTTP test, with the request and response as plain values.'],
        },
      ],
    },
    {
      title: 'Testing clients',
      blocks: [
        {
          title: '3. httptest.NewServer instead of Http::fake',
          text: [
            'Code that **calls** an API is tested against a real server on a random local port: `httptest.NewServer(handler)` starts one, `api.URL` is its address, and `api.Client()` a client for it. The handler plays the API, answering each path the way the real one would, including its failures.',
            '`fetchBooking` takes the base URL as a parameter for exactly this reason: in production it is the configured API, in the test it is `api.URL`.',
          ],
          ...file('client.go'),
        },
        {
          ...file('client_test.go', { test: { args: ['-run', 'TestFetchBooking', '-v'] } }),
          after: [
            '`defer api.Close()` stops the server at the end of the test. Laravel’s `Http::fake()` replaces the client; `httptest.NewServer` replaces the server, so the real client code runs, timeouts and status checks included.',
          ],
        },
      ],
    },
    {
      title: 'Ready for production',
      blocks: [
        {
          title: '4. Server timeouts',
          text: [
            '`http.ListenAndServe` uses a server with no timeouts at all: a client that opens a connection and sends one byte a minute holds it forever, and a few thousand such clients (a “slowloris” attack) use up the server. An `http.Server` with timeouts closes them:',
          ],
          table: [
            ['Field', 'Limits', 'Here'],
            ['`ReadHeaderTimeout`', 'the time to send the request line and headers', '5 s: the one every server needs'],
            ['`ReadTimeout`', 'the time to read the whole request, body included', '30 s'],
            ['`WriteTimeout`', 'the time from the end of the headers to the end of the response', '60 s: longer than any handler’s own timeout'],
            ['`IdleTimeout`', 'how long a keep-alive connection waits for the next request', '120 s'],
          ],
        },
        {
          title: '5. Graceful shutdown',
          text: [
            'A deploy stops the old process with SIGTERM. Killed at once, it drops every request in flight, and Laravel’s client sees connection errors. `srv.Shutdown(ctx)` instead stops accepting connections, waits for the requests in flight to finish (or for `ctx` to end), then returns.',
            '`signal.NotifyContext` returns a context that ends when one of the signals arrives ([the context lesson](L#24)). The server runs in a goroutine and reports its result on a channel ([the channels lesson](L#23)); `main` waits for whichever comes first, a failure to serve or a signal.',
          ],
          ...file('main.go', { run: { env: { SERVICE_API_KEY: '9f2c4e1ab7d05e38a1c6' }, serve: { port: 8080, exit: 0, requests: [['-s', '-i', 'http://127.0.0.1:8080/api/health']] } } }),
          after: [
            'The page stops the server with Ctrl-C after the request: `shutting down`, then `stopped cleanly`, and exit code 0. After `Shutdown`, `ListenAndServe` returns `http.ErrServerClosed`, which means “stopped on purpose”; anything else is a real failure.',
            'The 25 seconds must be shorter than what the platform waits before it kills the process for good: Docker waits 10 seconds by default (`stop_grace_period` changes it), Kubernetes 30. Set them together.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'tests/Feature/BookingApiTest.php',
        lang: 'php',
        code: String.raw`<?php
public function test_a_booking_needs_the_key(): void
{
    $this->getJson('/api/bookings/5522')->assertUnauthorized();
}

public function test_fetching_a_booking(): void
{
    Http::fake(['bookings.test/api/bookings/5522' => Http::response(['data' => ['id' => 5522]])]);
    // ...
}`,
        after: [
          'Feature tests and `Http::fake` map one to one onto `httptest.NewRecorder` and `httptest.NewServer`. The Go versions need no framework and no fakes registered globally, so tests can run in parallel with `t.Parallel()` without stepping on each other.',
          'PHP-FPM handles shutdown for you: it finishes the request and exits the worker. A Go service is the process, so draining in-flight requests is code you write once, in `main`.',
        ],
      },
    ],
  },
  practice: {
    summary: 'Learn Go with Tests: Command line & package structure; test the panic path',
    text: ['Do [Command line & package structure](https://quii.gitbook.io/learn-go-with-tests/build-an-application/command-line) in Learn Go with Tests: it splits one module into a library and two programs, the layout a service with a CLI grows into.'],
    blocks: [
      {
        title: 'Exercise: test recoverPanics',
        text: ['Add `recoverPanics` from [the middleware lesson](L#32) to this service and write a test that wraps a handler which panics, sends it a request with a recorder, and checks for a 500 with a JSON body. Give it a logger that writes to a `strings.Builder` ([the interfaces lesson](L#09)), and check that the panic’s message is in the log.'],
      },
    ],
  },
  next: 'Tomorrow is the build day: the analysis service Laravel calls, with batches that survive retries and deploys.',
};
