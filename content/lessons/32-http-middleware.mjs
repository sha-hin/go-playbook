// Week 5 · Day 4 · Middleware: logging with struct embedding, an API key, panics, timeouts.

const curl = (path, ...extra) => ['-s', '-i', ...extra, `http://127.0.0.1:8080${path}`];
const KEY = ['-H', 'Authorization: Bearer 9f2c4e1ab7d05e38a1c6'];

const head = imports => `package main

import (
${imports.map(i => `\t"${i}"`).join('\n')}
)`;
const BASIC = ['fmt', 'log/slog', 'net/http', 'os', 'time'];
const WITH_KEY = ['crypto/subtle', 'fmt', 'log/slog', 'net/http', 'os', 'strings', 'time'];

const HANDLERS = String.raw`func health(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok")
}

func showBooking(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, "{\"data\":{\"id\":%s,\"guest\":\"Omar\"}}\n", r.PathValue("id"))
}`;

const MORE_HANDLERS = String.raw`func report(w http.ResponseWriter, r *http.Request) {
	select {
	case <-time.After(3 * time.Second): // a report that takes too long
		fmt.Fprintln(w, "report ready")
	case <-r.Context().Done():
		// The client or a timeout gave up: stop working.
	}
}

func broken(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(r.URL.Path, "/")
	fmt.Fprintln(w, "property:", parts[3]) // a bug: /api/broken has only 3 parts
}`;

const LOGGING = String.raw`// statusRecorder is an http.ResponseWriter that remembers the status it was given.
type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// logRequests logs one line per request, after it has been answered.
func logRequests(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		logger.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.status, "ms", time.Since(start).Milliseconds())
	})
}`;

const API_KEY = String.raw`// requireAPIKey answers 401 unless the request carries "Authorization: Bearer <key>".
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

const RECOVER = String.raw`// recoverPanics turns a panic in a handler into a logged 500, instead of a dropped connection.
func recoverPanics(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				logger.Error("panic", "method", r.Method, "path", r.URL.Path, "panic", v)
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusInternalServerError)
				fmt.Fprintln(w, "{\"message\":\"Server Error\"}")
			}
		}()
		next.ServeHTTP(w, r)
	})
}`;

const program = (imports, parts, routes, handlers = HANDLERS) => `${head(imports)}

${handlers}

${parts.join('\n\n')}

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	apiKey := os.Getenv("SERVICE_API_KEY")
	if len(apiKey) < 20 {
		logger.Error("SERVICE_API_KEY must be set, at least 20 characters")
		os.Exit(1)
	}

	mux := http.NewServeMux()
${routes}

	logger.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", handler); err != nil {
		logger.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`;

const ENV = { SERVICE_API_KEY: '9f2c4e1ab7d05e38a1c6' };

const STEP1 = program(BASIC, [LOGGING], String.raw`	mux.HandleFunc("GET /api/health", health)
	mux.HandleFunc("GET /api/bookings/{id}", showBooking)
	handler := logRequests(logger, mux)
	_ = apiKey // used from the next section on`);

const STEP2 = program(WITH_KEY, [LOGGING, API_KEY], String.raw`	mux.HandleFunc("GET /api/health", health)
	mux.Handle("GET /api/bookings/{id}", requireAPIKey(apiKey, http.HandlerFunc(showBooking)))
	handler := logRequests(logger, mux)`);

const FINAL = program(WITH_KEY, [LOGGING, API_KEY, RECOVER], String.raw`	mux.HandleFunc("GET /api/health", health)
	mux.Handle("GET /api/bookings/{id}", requireAPIKey(apiKey, http.HandlerFunc(showBooking)))
	mux.Handle("GET /api/report", requireAPIKey(apiKey, http.TimeoutHandler(http.HandlerFunc(report), time.Second, "{\"message\":\"The report took too long.\"}")))
	mux.HandleFunc("GET /api/broken", broken)

	// The outermost runs first: log everything, including what a panic turned into.
	handler := logRequests(logger, recoverPanics(logger, mux))`, HANDLERS + '\n\n' + MORE_HANDLERS);

const block = (code, requests, extra = {}) => ({ path: 'main.go', module: 'service', code, run: { env: ENV, serve: { port: 8080, requests } }, ...extra });

export default {
  description: 'Week 5, Day 4 of Go for PHP developers: middleware as functions that wrap an http.Handler: request logging with a status recorder built by struct embedding, an API key check with constant-time comparison, recovering panics, and http.TimeoutHandler.',
  practiceTime: '60–75 min',
  intro: [
    'Laravel middleware is a class with a `handle($request, $next)` method. In Go it is a function that takes an `http.Handler` and returns another one, which does something before or after calling the first. Wrapping one handler in another is all there is to it: no kernel, no aliases.',
    'Today: request logging, which needs one new language idea (embedding), an API key check, a safety net for panics, and a timeout, all from the standard library.',
  ],
  sections: [
    {
      title: 'The shape',
      blocks: [
        {
          title: '1. http.Handler and http.HandlerFunc',
          text: [
            '`http.Handler` is an interface with one method, `ServeHTTP(w, r)` ([the interfaces lesson](L#09)). The mux is a `Handler`; so is anything you write with that method. `http.HandlerFunc(f)` converts a plain function with the handler signature into a `Handler`: it is a function type with a `ServeHTTP` method that calls the function.',
            'A middleware takes the `next` handler and returns `http.HandlerFunc(func(w, r) { …; next.ServeHTTP(w, r); … })`. Code before the call runs on the way in, code after it on the way out.',
          ],
        },
        {
          title: '2. Struct embedding: a type inside a type',
          text: [
            'To log the status, the middleware must see what the handler passed to `WriteHeader`. It hands the handler its own `ResponseWriter`, which records the status and passes everything on.',
            '`statusRecorder` **embeds** `http.ResponseWriter`: the field has a type and no name. Every method of the embedded value is available on `statusRecorder` itself, so it satisfies the interface without writing `Header` and `Write` by hand. It defines only `WriteHeader`, which replaces the embedded one and calls it with `r.ResponseWriter.WriteHeader`. Embedding is Go’s replacement for inheritance: reuse by containing, never by extending.',
          ],
          ...block(STEP1, [curl('/api/health'), curl('/api/bookings/5522'), curl('/api/nothing')]),
          after: [
            'The log shows each request after it was answered, with the status and the time it took. The status starts at 200 because a handler that never calls `WriteHeader` sends 200 when it first writes. `_ = apiKey` keeps the compiler quiet about the key until the next section uses it.',
          ],
        },
      ],
    },
    {
      title: 'Middleware you need',
      blocks: [
        {
          title: '3. An API key',
          text: [
            'The service is called by Laravel, not by browsers, so a shared key is enough: Laravel sends `Authorization: Bearer <key>` with `Http::withToken()`. `strings.CutPrefix` removes `Bearer ` and says whether it was there.',
            'The key is compared with `subtle.ConstantTimeCompare`, which takes the same time whether the first byte or the last one differs. A plain `==` returns at the first difference, and an attacker can measure that to guess the key byte by byte.',
            'Only the bookings route is wrapped. `mux.Handle` registers a `Handler` (here the wrapped one), where `HandleFunc` registers a function. The health check stays public, so a load balancer can call it.',
          ],
          ...block(STEP2, [curl('/api/health'), curl('/api/bookings/5522'), curl('/api/bookings/5522', ...KEY)]),
          after: ['`main` refuses to start without a key of at least 20 characters, the same rule as Laravel’s `APP_KEY`: a service that starts with an empty key accepts every request with an empty `Bearer`.'],
        },
        {
          title: '4. Panics and timeouts',
          text: [
            '`recover()` inside a deferred function stops a panic and returns its value ([the slices lesson](L#04) showed what a panic is). net/http already recovers a panic in a handler, but only by logging it and closing the connection: Laravel’s `Http` client sees a connection error and retries. `recoverPanics` answers a proper 500 instead, and logs the panic with the path.',
            '`http.TimeoutHandler(h, d, body)` runs `h`, and if it has not finished after `d`, answers **503** with `body` and cancels the request’s context, so a handler that watches `r.Context().Done()` stops working, as `report` does.',
          ],
          ...block(FINAL, [curl('/api/report', ...KEY), curl('/api/broken')]),
          after: [
            'The report was cut off after one second with a 503; the broken handler’s index out of range ([the slices lesson](L#04)) became a 500 with the panic in the log, and the server kept running. Every request still has its log line, because `logRequests` is outside `recoverPanics`.',
            '`recover` is for this one place: the edge of a request, so one bug cannot take the whole server down. Never use it as `try`/`catch` for errors; those are returned.',
          ],
        },
        {
          title: '5. The order',
          text: [
            '`logRequests(logger, recoverPanics(logger, mux))` reads from the outside in: a request passes `logRequests`, then `recoverPanics`, then the mux and the route’s own middleware; the response goes back the same way. Put logging first, so even a request that panicked is logged with its final status.',
            'With many middlewares the nesting gets deep, and small helpers like `chain(h, m1, m2, m3)` are common. The idea stays the same: functions around functions.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'app/Http/Middleware/RequireApiKey.php',
        lang: 'php',
        lint: true,
        code: String.raw`<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class RequireApiKey
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! hash_equals((string) config('services.analysis.key'), (string) $request->bearerToken())) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        return $next($request);
    }
}`,
        after: [
          '`hash_equals` is PHP’s constant-time comparison, `$next($request)` is `next.ServeHTTP(w, r)`, and the `Response` it returns is what Go’s `statusRecorder` reconstructs: in PHP the response is a value you can inspect after `$next`, in Go it has already been written by then, so you record what passes through.',
        ],
      },
    ],
  },
  practice: {
    summary: 'A request ID middleware',
    blocks: [
      {
        title: 'Exercise: X-Request-Id',
        text: ['Write `requestID(next http.Handler) http.Handler`: it takes the incoming `X-Request-Id` header, or makes one with `crypto/rand.Text()` when there is none, sets it on the response, and logs it in `logRequests`. Pass it from one middleware to the other with `context.WithValue` and a private key type, the standard way to carry a request-scoped value. Then send the same ID from Laravel with `Http::withHeaders()`, and you can follow one request through both logs.'],
      },
    ],
  },
  next: 'Tomorrow: testing handlers with httptest, and shutting the server down without dropping requests.',
};
