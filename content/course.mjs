// The course: 6 weeks, 7 days each, one lesson page per day. Days 1–5 teach, Day 6 builds the
// week's tool, Day 7 is the checkpoint. A lesson is published when it is in READY and its file exists
// in content/lessons/<slug>.mjs.
//
// n: lesson number (1–42) · week, day: where it sits · title: the page heading
// learn: one line under the heading · tags: the concepts it teaches (search + overview)
// kind: 'learn' | 'build' | 'checkpoint'

export const SETUP = {
  slug: '00-setup',
  title: 'Day 0: Set up Go',
  learn: 'Install Go 1.27, an editor that understands Go, and the two free companions. 30 minutes.',
  tags: ['go version', 'gopls', 'staticcheck', 'A Tour of Go'],
};

export const WEEKS = [
  { n: 1, title: 'Basics and a first CLI', tool: 'logstat v1', blurb: 'The go command, variables and zero values, functions that return errors, slices, maps and structs. You finish with a CLI that reads a real laravel.log.' },
  { n: 2, title: 'Methods, interfaces, errors, tests', tool: 'logstat v2', blurb: 'Pointers and methods, interfaces nobody has to declare, wrapped errors, packages and table tests. logstat gets real flags and clean errors.' },
  { n: 3, title: 'Real data and speed', tool: 'csv2json', blurb: 'JSON with struct tags, streaming CSV, structured logging, generics and the slices package. You benchmark a Go tool against the same thing in PHP.' },
  { n: 4, title: 'Concurrency and plugging into Laravel', tool: 'laravel-go-worker', blurb: 'Goroutines, channels, context, an HTTP client and Postgres, and a Go worker that processes what Laravel queues, with a limit on how much runs at once.' },
  { n: 5, title: 'HTTP services with net/http', tool: 'laravel-go-service', blurb: 'Routing, JSON and validation, middleware, errors as responses and tests with httptest, all from the standard library. Laravel calls it with `Http::post()`.' },
  { n: 6, title: 'Laravel Go', tool: 'the service on Laravel Go', blurb: 'Laravel’s own framework for Go (beta, v0.1.1), built on the net/http of Week 5: routes, typed validation, models, queues, workflows and tests, the Laravel way.' },
];

const L = (n, week, day, slug, title, learn, tags, kind = 'learn') => ({ n, week, day, slug, title, learn, tags, kind });

export const LESSONS = [
  L(1, 1, 1, '01-go-command', 'The go command and your first program', 'Create a module, run and build it, and read go.mod the way you read composer.json.', ['go mod init', 'go.mod', 'go run', 'go build', 'package main', 'fmt.Println']),
  L(2, 1, 2, '02-variables', 'Variables, types and zero values', 'One fixed type per variable, a zero value instead of null, conversions on purpose, and if and for.', ['var', ':=', 'zero values', 'type conversion', 'const', 'if', 'for']),
  L(3, 1, 3, '03-functions-errors', 'Functions and errors', 'Functions that return two values, and errors as ordinary values you check with if err != nil.', ['func', 'multiple results', 'error', 'errors.New', 'fmt.Errorf', 'strconv']),
  L(4, 1, 4, '04-slices-maps', 'Slices and maps', 'The list and the lookup table you will use every day, range over both, and the nil traps.', ['slices', 'append', 'range', 'maps', 'comma ok', 'nil']),
  L(5, 1, 5, '05-structs-switch', 'Structs and switch', 'Your own types: a struct with fields, a slice of structs, a named type with constants, and switch.', ['struct', 'struct literals', 'named types', 'iota', 'switch']),
  L(6, 1, 6, '06-logstat-v1', 'Build logstat v1', 'A CLI that reads a laravel.log and counts entries by level, using only what this week taught.', ['os.Args', 'os.Open', 'bufio.Scanner', 'defer', 'os.Exit'], 'build'),
  L(7, 1, 7, '07-checkpoint-1', 'Week 1 checkpoint', 'Five broken programs to fix and explain. Pass them all before Week 2.', ['errors', 'slices', 'maps'], 'checkpoint'),

  L(8, 2, 1, '08-pointers-methods', 'Pointers and methods', 'Change a value through a pointer, and give a type methods, with a value or a pointer receiver.', ['pointers', '&', '*', 'methods', 'pointer receivers']),
  L(9, 2, 2, '09-interfaces', 'Interfaces', 'An interface lists methods, and any type that has them satisfies it, without saying so.', ['interface', 'implicit implementation', 'fmt.Stringer', 'type switch', 'any']),
  L(10, 2, 3, '10-error-wrapping', 'Wrapping and inspecting errors', 'Add context with %w, check for a known error with errors.Is, and read a custom error with errors.As.', ['%w', 'errors.Is', 'errors.As', 'sentinel errors', 'custom error types']),
  L(11, 2, 4, '11-packages', 'Packages and project layout', 'Split a program into packages, export with a capital letter, and keep internal code internal.', ['package', 'exported names', 'internal/', 'go.mod module path']),
  L(12, 2, 5, '12-tests', 'Tests with go test', 'A test is a function in a _test.go file, and a table of cases covers the edges in a few lines.', ['go test', 'testing.T', 'table tests', 't.Run', 'coverage']),
  L(13, 2, 6, '13-logstat-v2', 'Build logstat v2', 'Real flags with the flag package, errors with context, a parser in its own package, and tests for it.', ['flag', 'packages', 'error wrapping', 'table tests'], 'build'),
  L(14, 2, 7, '14-checkpoint-2', 'Week 2 checkpoint', 'go vet and staticcheck clean, every error checked, and every failure ends in a clear message.', ['go vet', 'staticcheck', 'errors'], 'checkpoint'),

  L(15, 3, 1, '15-json', 'JSON and struct tags', 'Typed json_encode and json_decode: struct tags name the fields, and unknown or missing fields are your call.', ['encoding/json', 'struct tags', 'Marshal', 'Unmarshal', 'Decoder']),
  L(16, 3, 2, '16-csv', 'Streaming CSV', 'Read a huge CSV one row at a time, and report bad rows instead of stopping.', ['encoding/csv', 'io.Reader', 'bufio', 'error reports']),
  L(17, 3, 3, '17-slog', 'Structured logging with slog', 'Log lines with fields, as text or JSON, on stderr, at the level you choose.', ['log/slog', 'levels', 'JSON logs', 'stderr']),
  L(18, 3, 4, '18-generics', 'Generics', 'Write a function once for many types, with type parameters and constraints.', ['type parameters', 'constraints', 'comparable', 'cmp.Ordered']),
  L(19, 3, 5, '19-closures-slices', 'Closures and the slices package', 'Functions as values, what a closure captures, and sorting and searching with slices and maps.', ['closures', 'func values', 'slices.SortFunc', 'maps.Keys']),
  L(20, 3, 6, '20-csv2json', 'Build csv2json', '100K survey rows to JSON Lines with validation, benchmarked against PHP.', ['encoding/csv', 'encoding/json', 'benchmark'], 'build'),
  L(21, 3, 7, '21-checkpoint-3', 'Week 3 checkpoint', 'Flat memory on a 1M-row file, and bad rows never stop the run.', ['streaming', 'memory'], 'checkpoint'),

  L(22, 4, 1, '22-goroutines', 'Goroutines and WaitGroup', 'Run work at the same time with go, and wait for all of it with a WaitGroup.', ['goroutines', 'go', 'sync.WaitGroup', 'sync.Mutex']),
  L(23, 4, 2, '23-channels', 'Channels and select', 'Send values between goroutines, close a channel to say “done”, and wait on several with select.', ['channels', 'close', 'range over channel', 'select']),
  L(24, 4, 3, '24-context-http', 'context and the HTTP client', 'Cancel work and set deadlines with context, and call APIs with timeouts and status checks.', ['context', 'WithTimeout', 'net/http client', 'status codes']),
  L(25, 4, 4, '25-database', 'Postgres with database/sql and pgx', 'A connection pool, queries with placeholders, scanning rows into structs, and transactions, on your Laravel database.', ['database/sql', 'pgx', 'QueryContext', 'transactions']),
  L(26, 4, 5, '26-errgroup-pools', 'errgroup, worker pools and the race detector', 'Run many tasks with a limit, stop all of them on the first error, and catch data races with -race.', ['errgroup', 'SetLimit', 'worker pools', '-race']),
  L(27, 4, 6, '27-worker', 'Build the Laravel worker', 'An artisan command queues a batch, the Go worker processes it concurrently and writes results in one transaction.', ['goroutines', 'database/sql', 'Process facade'], 'build'),
  L(28, 4, 7, '28-checkpoint-4', 'Week 4 checkpoint', 'Kill the database mid-run: Laravel gets a clear error and no half-written batch.', ['failure handling'], 'checkpoint'),

  L(29, 5, 1, '29-http-routing', 'Routing and handlers', 'An http.ServeMux with methods and path parameters in its patterns, and handlers.', ['net/http', 'ServeMux', 'HandlerFunc', 'PathValue']),
  L(30, 5, 2, '30-http-json', 'JSON in and out, with validation', 'Decode request bodies into structs, validate them like a Form Request, and answer 422.', ['json.Decoder', 'validation', '422']),
  L(31, 5, 3, '31-http-dependencies', 'Shared dependencies and errors as responses', 'Handlers as methods on a struct that holds the pool, and one place that turns errors into status codes.', ['dependency injection', 'error responses', 'status codes']),
  L(32, 5, 4, '32-http-middleware', 'Middleware', 'Wrap handlers: logging, an API key check, timeouts and panics recovered.', ['middleware', 'http.Handler', 'API keys']),
  L(33, 5, 5, '33-http-testing', 'Tests and graceful shutdown', 'Test handlers with httptest, and stop the server without dropping requests.', ['httptest', 'graceful shutdown', 'signal.NotifyContext']),
  L(34, 5, 6, '34-service', 'Build the service', 'POST a batch, poll its status, and Laravel calls it with Http.', ['net/http', 'goroutines', 'Http facade'], 'build'),
  L(35, 5, 7, '35-checkpoint-5', 'Week 5 checkpoint', 'Integration tests against a fresh database, and the service’s exit check.', ['integration tests'], 'checkpoint'),

  L(36, 6, 1, '36-laravel-go', 'Laravel Go: install and the shape of an app', 'The CLI, a new application, and every folder next to the PHP Laravel one it stands for.', ['Laravel Go', 'laravel CLI', 'services.go', 'route:list']),
  L(37, 6, 2, '37-lg-routes-validation', 'Routes, middleware and validation', 'Route files and groups, middleware, and validation on a typed struct.', ['routes', 'middleware', 'validation']),
  L(38, 6, 3, '38-lg-models', 'Models and migrations', 'Models as plain structs, a query builder with generics, relations and migrations in Go.', ['models', 'query builder', 'migrations', 'relations']),
  L(39, 6, 4, '39-lg-queues-tasks', 'Queues and tasks', 'Jobs as structs with a Handle method, retries, and several queries at once with the task package.', ['queues', 'jobs', 'task']),
  L(40, 6, 5, '40-lg-workflows', 'Workflows', 'A long process written as one method: each step runs once, and the flow survives restarts.', ['workflows', 'durable execution']),
  L(41, 6, 6, '41-lg-service', 'Build the service on Laravel Go', 'The Week 5 analysis service again: the queue takes over the background work, the rules stay yours.', ['Laravel Go', 'queues'], 'build'),
  L(42, 6, 7, '42-checkpoint-6', 'Tests and the Week 6 checkpoint', 'Tests through the full HTTP stack, and when to pick net/http, Laravel Go or PHP Laravel.', ['go test', 'Laravel Go testing'], 'checkpoint'),
];

// Published lessons. Everything else shows as "Soon" on the overview.
const READY = new Set(Array.from({ length: 42 }, (_, i) => i + 1));
for (const l of LESSONS) l.ready = READY.has(l.n);

export const weekOf = lesson => WEEKS.find(w => w.n === lesson.week);
