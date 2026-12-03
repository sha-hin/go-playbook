// Week 6 · Day 6 · Build day: the analysis service of Week 5, on Laravel Go. Same API, same rules; the
// framework's queue, models, validation and second database connection replace the hand-written parts.

import { starter } from './36-laravel-go.mjs';
import { SCHEMA as WEEK5_SCHEMA } from './34-service.mjs';

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const SERVICES = go`package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	// APIKey is the key the Laravel app sends as a Bearer token.
	APIKey string
	// AnalysisURL is the endpoint that scores one evaluation's comments.
	AnalysisURL string
	// Concurrency is how many evaluations of a batch are analysed at the same time.
	Concurrency int
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		APIKey:      env.String("SERVICE_API_KEY", ""),
		AnalysisURL: env.String("ANALYSIS_URL", ""),
		Concurrency: env.Int("ANALYSIS_CONCURRENCY", 8),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}`;

const APIKEYS = go`package apikeys

import (
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"

	"go.laravel.com/web"

	"app/services"
)

// Required lets a request through only with the API key as its Bearer token.
type Required struct{}

func (Required) Handle(r *web.Request, next web.Next) *web.Response {
	key := services.From(r).APIKey
	if len(key) < 20 {
		return web.Fail(errors.New("apikeys: SERVICE_API_KEY must be set, with at least 20 characters"))
	}

	sent, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || subtle.ConstantTimeCompare([]byte(sent), []byte(key)) != 1 {
		return web.Abort(http.StatusUnauthorized)
	}

	return next(r)
}`;

const MIGRATION = go`package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createAnalysisBatchesTables(ctx context.Context) error {
	err := schema.Create(ctx, "analysis_batches", func(table *schema.Blueprint) {
		table.ID()
		table.String("reference").Length(100).Unique()
		table.JSONB("evaluation_ids")
		table.String("status").Length(20).Default("queued")
		table.Integer("total")
		table.Integer("analysed").Default(0)
		table.Integer("failed").Default(0)
		table.String("error").Nullable()
		table.Timestamps()
	})
	if err != nil {
		return err
	}

	return schema.Create(ctx, "analysis_batch_failures", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("analysis_batch_id").Constrained().CascadeOnDelete()
		table.BigInteger("evaluation_id")
		table.String("reason")
		table.Boolean("retryable")
	})
}`;

const MIGRATIONS = go`package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000002_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_05_090000_create_analysis_batches_tables", Run: createAnalysisBatchesTables},
}`;

const BATCH_MODEL = go`package models

import (
	"time"

	"go.laravel.com/db"
)

type BatchStatus string

const (
	Queued  BatchStatus = "queued"
	Running BatchStatus = "running"
	Done    BatchStatus = "done"
	Failed  BatchStatus = "failed"
)

type AnalysisBatch struct {
	ID            int64            ´json:"id"´
	Reference     string           ´json:"reference"´
	EvaluationIDs db.JSON[[]int64] ´json:"-" db:"evaluation_ids"´
	Status        BatchStatus      ´json:"status" db:",default"´
	Total         int              ´json:"total"´
	Analysed      int              ´json:"analysed" db:",default"´
	Failed        int              ´json:"failed" db:",default"´
	Error         *string          ´json:"error"´
	CreatedAt     time.Time        ´json:"created_at"´
	UpdatedAt     time.Time        ´json:"updated_at"´

	Failures []AnalysisBatchFailure ´json:"failures,omitzero" model:"has_many"´
}

type AnalysisBatchFailure struct {
	ID              int64  ´json:"-"´
	AnalysisBatchID int64  ´json:"-"´
	EvaluationID    int64  ´json:"evaluation_id"´
	Reason          string ´json:"reason"´
	Retryable       bool   ´json:"retryable"´
}`;

const EVALUATION_MODEL = go`package models

import "time"

// Evaluation and Answer are tables of the PHP Laravel app, on the "laravel" connection.
type Evaluation struct {
	ID            int64      ´json:"id"´
	School        string     ´json:"school"´
	Status        string     ´json:"status"´
	AverageTenths *int       ´json:"average_tenths"´
	Positive      *int       ´json:"positive"´
	Negative      *int       ´json:"negative"´
	Neutral       *int       ´json:"neutral"´
	AnalysedAt    *time.Time ´json:"analysed_at"´
	CreatedAt     *time.Time ´json:"created_at"´
	UpdatedAt     *time.Time ´json:"updated_at"´

	Answers []Answer ´json:"answers,omitzero" model:"has_many"´
}

type Answer struct {
	ID           int64   ´json:"id"´
	EvaluationID int64   ´json:"evaluation_id"´
	Question     string  ´json:"question"´
	Score        int     ´json:"score"´
	Comment      *string ´json:"comment"´
}`;

const ANALYSIS = go`package analysis

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"go.laravel.com/httpclient"
)

// Sentiment is what the analysis API returns for one evaluation's comments.
type Sentiment struct {
	Positive int ´json:"positive"´
	Negative int ´json:"negative"´
	Neutral  int ´json:"neutral"´
}

// Failure is why one evaluation could not be analysed, and whether asking again later may work.
type Failure struct {
	Reason    string
	Retryable bool
}

// Analyse makes up to three attempts. Only connection failures, timeouts, 429 and 5xx are retried.
func Analyse(ctx context.Context, url string, evaluationID int64, comments []string) (Sentiment, *Failure) {
	res, err := httpclient.EnsureSuccessful().
		Timeout(10*time.Second).
		Retry(3, 200*time.Millisecond, 400*time.Millisecond).
		RetryWhen(retryable).
		JSON(map[string]any{"evaluation_id": evaluationID, "comments": comments}).
		Post(ctx, url)
	if err != nil {
		return Sentiment{}, &Failure{Reason: err.Error(), Retryable: retryable(err, 0)}
	}

	s, err := res.JSON[Sentiment]()
	if err != nil {
		return Sentiment{}, &Failure{Reason: fmt.Sprintf("the analysis API sent an unexpected body: %v", err)}
	}

	return s, nil
}

// retryable is true for an error that may go away: no connection, a timeout, 429 or 5xx.
func retryable(err error, attempt int) bool {
	var unreachable *httpclient.ConnectionError
	if errors.As(err, &unreachable) {
		return true
	}
	var status *httpclient.StatusError
	if errors.As(err, &status) {
		return status.Response.Status == http.StatusTooManyRequests || status.Response.Status >= 500
	}
	return false
}`;

const JOB = go`package jobs

import (
	"cmp"
	"context"
	"fmt"
	"log/slog"
	"slices"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/queue"
	"go.laravel.com/task"

	"app/analysis"
	"app/models"
	"app/services"
)

// AnalyseBatch analyses every evaluation of a batch and saves the results.
type AnalyseBatch struct {
	Batch models.AnalysisBatch ´queue:"model"´
}

func (AnalyseBatch) JobOptions() queue.Options {
	return queue.Options{
		Tries:   3,
		Backoff: []time.Duration{10 * time.Second, time.Minute},
		Timeout: 2 * time.Minute,
	}
}

// result is one evaluation's outcome: a sentiment, or why there is none.
type result struct {
	evaluation models.Evaluation
	sentiment  analysis.Sentiment
	failure    *analysis.Failure
}

func (j AnalyseBatch) Handle(ctx context.Context) error {
	batch := j.Batch
	if batch.Status == models.Done || batch.Status == models.Failed {
		return nil // a job that ran twice: the first run finished it
	}
	if err := model.Update(ctx, &batch, db.Values{"status": models.Running}); err != nil {
		return err
	}

	laravel := db.Connection(ctx, "laravel")
	evaluations, err := model.Query[models.Evaluation]().
		With("answers").
		OrderBy("id").
		FindMany(laravel, batch.EvaluationIDs.V)
	if err != nil {
		return fmt.Errorf("loading the evaluations of batch %d: %w", batch.ID, err)
	}

	var failures []models.AnalysisBatchFailure
	found := map[int64]bool{}
	var todo []models.Evaluation
	for _, e := range evaluations {
		found[e.ID] = true
		if len(e.Answers) == 0 {
			failures = append(failures, models.AnalysisBatchFailure{EvaluationID: e.ID, Reason: "no answers"})
			continue
		}
		todo = append(todo, e)
	}
	for _, id := range batch.EvaluationIDs.V {
		if !found[id] {
			failures = append(failures, models.AnalysisBatchFailure{EvaluationID: id, Reason: "no such evaluation"})
		}
	}

	url := services.From(ctx).AnalysisURL
	results, err := task.Map(ctx, todo, services.From(ctx).Concurrency, func(ctx context.Context, e models.Evaluation) (result, error) {
		var comments []string
		for _, a := range e.Answers {
			if a.Comment != nil {
				comments = append(comments, *a.Comment)
			}
		}
		s, failure := analysis.Analyse(ctx, url, e.ID, comments)
		return result{evaluation: e, sentiment: s, failure: failure}, nil
	})
	if err != nil {
		return err
	}

	var analysed []result
	for _, r := range results {
		if r.failure != nil {
			failures = append(failures, models.AnalysisBatchFailure{EvaluationID: r.evaluation.ID, Reason: r.failure.Reason, Retryable: r.failure.Retryable})
			continue
		}
		analysed = append(analysed, r)
	}
	slices.SortFunc(failures, func(a, b models.AnalysisBatchFailure) int { return cmp.Compare(a.EvaluationID, b.EvaluationID) })

	// Nothing analysed, and every failure temporary: the analysis API is down. The batch fails as a
	// whole and nothing is saved, so the Laravel app can send it again later.
	if len(analysed) == 0 && len(failures) > 0 && !slices.ContainsFunc(failures, func(f models.AnalysisBatchFailure) bool { return !f.Retryable }) {
		reason := "the analysis API is unavailable: " + failures[0].Reason
		slog.WarnContext(ctx, "batch failed", "batch", batch.ID, "reason", reason)
		return model.Update(ctx, &batch, db.Values{"status": models.Failed, "error": reason})
	}

	// The results go to the Laravel app's database in one transaction...
	err = db.Transaction(laravel, func(ctx context.Context) error {
		for _, r := range analysed {
			e := r.evaluation
			_, err := model.Query[models.Evaluation]().WhereEq("id", e.ID).Update(ctx, db.Values{
				"status":         "analysed",
				"average_tenths": averageTenths(e.Answers),
				"positive":       r.sentiment.Positive,
				"negative":       r.sentiment.Negative,
				"neutral":        r.sentiment.Neutral,
				"analysed_at":    time.Now(),
			})
			if err != nil {
				return fmt.Errorf("saving evaluation %d: %w", e.ID, err)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	// ...and the batch's outcome to this app's database, in another. A crash between the two runs the
	// job again, which writes the same results again: harmless.
	return db.Transaction(ctx, func(ctx context.Context) error {
		for i := range failures {
			failures[i].AnalysisBatchID = batch.ID
		}
		if len(failures) > 0 {
			if err := model.CreateMany(ctx, failures); err != nil {
				return fmt.Errorf("saving the failures of batch %d: %w", batch.ID, err)
			}
		}
		if err := model.Update(ctx, &batch, db.Values{"status": models.Done, "analysed": len(analysed), "failed": len(failures)}); err != nil {
			return err
		}
		slog.InfoContext(ctx, "batch done", "batch", batch.ID, "analysed", len(analysed), "failed", len(failures))
		return nil
	})
}

// averageTenths is the average score × 10, in whole numbers: [5, 4, 4] is 43.
func averageTenths(answers []models.Answer) int {
	sum := 0
	for _, a := range answers {
		sum += a.Score
	}
	return sum * 10 / max(len(answers), 1)
}`;

const JOBS = go`package jobs

var All = []any{
	AnalyseBatch{},
}`;

const HANDLERS = go`package batches

import (
	"context"
	"fmt"
	"net/http"
	"slices"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/queue"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/jobs"
	"app/models"
)

type StoreBatch struct {
	Reference     string  ´json:"reference"´
	EvaluationIDs []int64 ´json:"evaluation_ids"´
}

func (f *StoreBatch) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Reference, rule.Required, rule.Max(100)),
		rule.Field(&f.EvaluationIDs, rule.Required, rule.Max(1000), rule.Each(rule.Min(1))),
	)
}

// Store answers 202 for a new batch, 200 for a retry of the same one, and 409 for a reference that
// was already used for other evaluations.
func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreBatch]()
	if err != nil {
		return web.Fail(err)
	}
	ids := slices.Clone(form.EvaluationIDs)
	slices.Sort(ids)
	ids = slices.Compact(ids)

	batch := models.AnalysisBatch{Reference: form.Reference, EvaluationIDs: db.NewJSON(ids), Total: len(ids)}
	err = db.Transaction(r, func(ctx context.Context) error {
		if err := model.Create(ctx, &batch); err != nil {
			return err
		}
		_, err := queue.Dispatch(ctx, jobs.AnalyseBatch{Batch: batch})
		return err
	})
	if db.IsUniqueViolation(err) {
		existing, err := model.Query[models.AnalysisBatch]().With("failures").WhereEq("reference", form.Reference).First(r)
		if err != nil {
			return web.Fail(err)
		}
		if !slices.Equal(existing.EvaluationIDs.V, ids) {
			return web.Abortf(http.StatusConflict, "The reference %q was already used for other evaluations.", form.Reference)
		}
		return web.JSON(existing)
	}
	if err != nil {
		return web.Fail(err)
	}

	batch.Failures = []models.AnalysisBatchFailure{} // a new batch has none yet: [] in the JSON, as in Show
	return web.JSON(batch).WithStatus(http.StatusAccepted).WithHeader("Location", fmt.Sprintf("/api/batches/%d", batch.ID))
}

func Show(r *web.Request) *web.Response {
	batch, err := model.Query[models.AnalysisBatch]().With("failures").FromRoute(r, "batch")
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(batch)
}`;

const ROUTES = go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/apikeys"
	"app/handlers/batches"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Middleware(apikeys.Required{}).Resource("batches", routing.Resource{
		Store: batches.Store,
		Show:  batches.Show,
	})
}`;

export const BOOTSTRAP = starter('bootstrap/app.go').replace(
  '\t\tServices: laravel.BuildServices(services.New),\n\t}\n}',
  `\t\tServices:  laravel.BuildServices(services.New),
		Configure: configure,
	}
}

// configure adds the PHP Laravel app's database as the "laravel" connection: its evaluations and
// answers are read and written there, never copied.
func configure(cfg *config.Config, env *config.Env) {
	cfg.Database.Connections = map[string]config.Connection{
		"laravel": {URL: env.String("LARAVEL_DATABASE_URL", "")},
	}
}`,
);

export const SOURCES = {
  'bootstrap/app.go': BOOTSTRAP,
  'services/services.go': SERVICES,
  'apikeys/apikeys.go': APIKEYS,
  'database/migrations/2026_12_05_090000_create_analysis_batches_tables.go': MIGRATION,
  'database/migrations/migrations.go': MIGRATIONS,
  'models/analysis_batch.go': BATCH_MODEL,
  'models/evaluation.go': EVALUATION_MODEL,
  'analysis/analysis.go': ANALYSIS,
  'jobs/analyse_batch.go': JOB,
  'jobs/jobs.go': JOBS,
  'handlers/batches/batches.go': HANDLERS,
  'routes/api.go': ROUTES,
};
export const file = (path, extra = {}) => ({ path, code: SOURCES[path], app: true, files: Object.fromEntries(Object.entries(SOURCES).filter(([p]) => p !== path)), ...extra });

// The PHP app's tables, as Week 5 left them, in the course's `nordic` database.
export const PHP_TABLES = WEEK5_SCHEMA;
export const KEY = '9f2c4e1ab7d05e38a1c6';
export const ENV = { SERVICE_API_KEY: KEY, ANALYSIS_URL: 'http://127.0.0.1:8000/api/analyse', LARAVEL_DATABASE_URL: 'postgres://postgres@127.0.0.1:5432/nordic' };
const auth = ['-H', `Authorization: Bearer ${KEY}`];
const post = (body, extra = auth) => ['-s', '-i', '-X', 'POST', ...extra, '-H', 'Content-Type: application/json', '-d', body, 'http://127.0.0.1:8080/api/batches'];
const get = path => ['-s', ...auth, `http://127.0.0.1:8080${path}`];
const serveRun = (requests, env = {}, after) => ({
  ...file('jobs/analyse_batch.go'),
  hideCode: true,
  run: { env: { ...ENV, ...env }, databases: { nordic: PHP_TABLES }, setup: [['migrate']], serve: { port: 8080, alongside: [['queue:work']], requests } },
  after,
});

export default {
  description: 'Build day: the Week 5 analysis service rebuilt on Laravel Go. The same API and the same rules (202 and a reference that makes retries safe, 409 for a reused reference, failures with reasons), with the framework’s validation, models, queue and a second database connection to the PHP app’s tables in place of the hand-written parts.',
  practiceTime: '3 h',
  intro: [
    '[The Week 5 build day](L#34) wrote an analysis service on `net/http`: config, error mapping, a goroutine runner that resumed batches at startup, a two-stage graceful shutdown. Today the same service on Laravel Go, with the same API, so the PHP client of that day works unchanged.',
    'The point of the day is the split. The framework takes over what every service needs (routes, validation, the queue, retries of a job, shutdown). The rules that make this service correct are still yours to write, and the code below keeps them where you can read them.',
  ],
  task: {
    channel: '#backend',
    when: 'Friday 11:10',
    messages: [
      ['Omar · backend', 'The analysis service works, but I’m the only one who can change it. It has its own runner, its own shutdown code, its own error mapping. Nobody else on the team reads that.'],
      ['Lina · tech lead', 'Laravel Go is out. Can we move it there and keep the API exactly as it is? The Laravel job that polls it must not change.'],
      ['Omar · backend', 'And keep the guarantees: a retried POST never starts a second batch, and a deploy never loses one. Our app’s tables stay in our database; the service doesn’t get to create a `users` table next to ours.'],
    ],
  },
  sections: [
    {
      title: 'The design',
      blocks: [
        {
          table: [
            ['Week 5, by hand', 'Laravel Go'],
            ['`config.go`: env vars, checked at startup', '`services/services.go`, `.env`, and checks where each value is used'],
            ['`http.go`: errors mapped to statuses, JSON, the request log', '`web.Fail`, `web.Abortf`, the framework’s JSON errors and log'],
            ['`storeRequest.validate`', '`StoreBatch.Rules`, a 422 in Laravel’s shape'],
            ['`db.go`: SQL in strings, rows scanned by hand', 'models, `model.Create`, `With("failures")`'],
            ['`process.go`: a goroutine runner, resume at startup', 'a queued job: it is a row in `jobs` until it has run'],
            ['`main.go`: signals, two-stage shutdown', 'built in: the server and the worker finish what is in progress'],
            ['one database, shared with the PHP app', 'its own database, and a `laravel` connection for the PHP app’s tables'],
          ],
          after: [
            'The last row is Omar’s condition. A Laravel Go app has framework tables with the same names as PHP Laravel’s: `users`, `sessions`, `cache`, `jobs`, `failed_jobs`. Pointed at the PHP app’s database, `migrate` would collide with them. So the service keeps its own database (`DATABASE_URL`) for its batches and its queue, and reaches `evaluations` and `answers` through a second connection.',
          ],
        },
        {
          path: 'analysis/',
          lang: 'tree',
          fragment: true,
          code: String.raw`analysis/                       (laravel new analysis --go)
├── bootstrap/app.go            (+ the "laravel" database connection)
├── services/services.go        (SERVICE_API_KEY, ANALYSIS_URL, ANALYSIS_CONCURRENCY)
├── apikeys/apikeys.go          (the Bearer key)
├── database/migrations/        (+ analysis_batches, analysis_batch_failures)
├── models/
│   ├── analysis_batch.go       (this app's tables)
│   └── evaluation.go           (the PHP app's tables)
├── analysis/analysis.go        (the analysis API client)
├── jobs/analyse_batch.go       (the work, and the rules)
├── handlers/batches/batches.go (POST and GET)
└── routes/api.go`,
        },
      ],
    },
    {
      title: 'Step 1: settings and the second database',
      blocks: [
        {
          text: [
            '`Configure` adds named database connections. `"laravel"` reads its URL from `LARAVEL_DATABASE_URL`; an empty one makes each query on that connection fail with an error that says so, and connections open on the first query, so a database that is down does not stop the app from starting.',
          ],
          ...file('bootstrap/app.go'),
        },
        {
          text: ['The service’s own settings. Each has a fallback, and the code that uses a setting checks it, so `migrate` and `key:generate` run on a fresh clone:'],
          ...file('services/services.go'),
        },
        {
          text: ['[The routes lesson](L#37)’s middleware, with Week 5’s rule that a key shorter than 20 characters is no key at all:'],
          ...file('apikeys/apikeys.go'),
        },
      ],
    },
    {
      title: 'Step 2: tables and models',
      blocks: [
        {
          text: [
            'Week 5 stored the ids in a Postgres `bigint[]`. The schema builder writes SQL for four databases and has no array column, so the ids go into a `jsonb` column instead. `unique()` on `reference` is still what makes a retried POST safe when two copies arrive at once.',
          ],
          ...file('database/migrations/2026_12_05_090000_create_analysis_batches_tables.go'),
        },
        {
          text: ['The batch, its failures, and the statuses as constants:'],
          ...file('models/analysis_batch.go'),
          after: [
            'Look at the tag on `EvaluationIDs`. Without it, the column name is the field’s name in snake case, and the snake case of `EvaluationIDs` is `evaluation_i_ds`: every insert failed with “column evaluation_i_ds does not exist” until the tag named the column. A field with an initialism (`IDs`, `URL`, `HTTP`) needs a `db` tag whenever the column is not what the rule makes of it.',
            '`db.JSON[[]int64]` stores the slice as JSON and gives it back in `.V`. `json:"-"` keeps the ids out of the API’s answers, as in Week 5. `Failures` is a `has_many`: the foreign key is the model’s name plus `_id`, `analysis_batch_id`.',
          ],
        },
        {
          text: ['The PHP app’s two tables, as models. Nothing in them says which database they live in: that is decided by the context each query gets.'],
          ...file('models/evaluation.go'),
          after: ['Every column the PHP migration made nullable is a pointer here, and there is no migration for these tables in this app: they belong to the PHP app, which migrates them.'],
        },
      ],
    },
    {
      title: 'Step 3: the analysis client',
      blocks: [
        {
          text: [
            'Week 5’s `Analyser` was 97 lines with its own retry loop. `httpclient` has retries: `Retry(3, waits…)` with `RetryWhen` choosing which errors are worth another try. `EnsureSuccessful` makes any status outside 2xx an error, so a 422 is a `*StatusError` that `retryable` rejects:',
          ],
          ...file('analysis/analysis.go'),
          after: ['The rule is Week 4’s: retry no connection, timeouts, 429 and 5xx; never a 4xx, because the same request gets the same answer. A `Failure` remembers whether it was temporary, which the job needs.'],
        },
      ],
    },
    {
      title: 'Step 4: the job',
      blocks: [
        {
          text: [
            'Everything that was `process.go`, as a job. `db.Connection(ctx, "laravel")` returns a context whose queries run on the PHP app’s database; `FindMany` loads the batch’s evaluations with their answers in two queries, and `task.Map` analyses them with at most `Concurrency` calls at once ([the queues and tasks lesson](L#39)).',
          ],
          ...file('jobs/analyse_batch.go'),
          after: [
            'The decisions are Week 5’s, line for line: an evaluation that does not exist or has no answers is a failure that is not retryable; when nothing was analysed and every failure was temporary, the API is down, the batch fails as a whole and nothing is saved.',
            'Two databases means two transactions, not one: there is no transaction across two databases. So the order matters. The results go first, to the PHP app; the batch is marked `done` second. A crash between the two leaves the batch `running`, the job runs again (it has `Tries: 3`), and it writes the same results again, which is harmless. The other order could mark a batch done whose results were never saved.',
            'The first `if` makes a job that runs twice harmless too. The resume-at-startup code of Week 5 is gone: when a worker is killed or its server crashes, the job it was running is still reserved in `jobs`, and another worker reclaims it about a minute later; the interrupted run counts as one of its 3 tries.',
          ],
        },
      ],
    },
    {
      title: 'Step 5: the handlers',
      blocks: [
        {
          text: [
            '`Store` keeps Omar’s three cases. The batch is created and the job dispatched in **one** transaction: the job is pushed only when the batch is committed ([the queues lesson](L#39)), so a worker never looks for a batch that is not there yet, and a failed insert dispatches nothing.',
          ],
          ...file('handlers/batches/batches.go'),
          after: [
            'A second POST with the same reference breaks the unique index. `db.IsUniqueViolation(err)` recognises it, the stored batch is read, and the sorted ids decide: the same ids are a retry and get 200, others get 409. Week 5 did the same with `on conflict do nothing`; here the database’s refusal is the signal.',
          ],
        },
        {
          text: ['Two routes behind the key, with the same paths as Week 5:'],
          ...file('routes/api.go', { run: { env: ENV, commands: [['route:list', '--path=api', '--middleware']] } }),
        },
      ],
    },
    {
      title: 'Run it: one click',
      blocks: [
        serveRun([
          post('{"reference": "dashboard-7f3a", "evaluation_ids": [1043, 1042, 1042, 1044, 9999]}'),
          { wait: 4000 },
          get('/api/batches/1'),
          post('{"reference": "dashboard-7f3a", "evaluation_ids": [1042, 1043, 1044, 9999]}'),
          post('{"reference": "dashboard-7f3a", "evaluation_ids": [1045]}'),
        ], {}, [
          'The same answers as Week 5: 202 with a `Location` and the batch `queued`, then `done` with two evaluations analysed and two failures with their reasons; the retry with the ids in another order gets 200 and the same batch; other ids get 409.',
          'The worker’s log has the job and the `batch done` line, which carries the job’s name and ID because it was logged with `slog.InfoContext(ctx, …)`. The results are in the PHP app’s `evaluations` rows 1042 and 1043, where the Laravel dashboard reads them.',
        ]),
        serveRun([
          post('{"reference": "dashboard-8c01", "evaluation_ids": [1042]}', []),
          post('{"reference": "", "evaluation_ids": [1042, 0]}'),
          get('/api/batches/77'),
        ], {}, ['No key: 401. A bad body: 422 with every field’s message, including the id at index 1. A batch that does not exist: 404.']),
      ],
    },
    {
      title: 'When things go wrong',
      blocks: [
        {
          title: 'The analysis API is down',
          ...serveRun([
            post('{"reference": "dashboard-9d22", "evaluation_ids": [1042, 1045]}'),
            { wait: 4000 },
            get('/api/batches/1'),
          ], { ANALYSIS_URL: 'http://127.0.0.1:8999/api/analyse' }),
          after: ['Each call was tried three times, 200 ms and 400 ms apart, then the batch failed as a whole with the reason, and no evaluation was touched: Week 5’s outcome, without its retry loop.'],
        },
        {
          title: 'A deploy during a batch',
          text: [
            'Ctrl-C, or the SIGTERM of a deploy, tells the worker to stop claiming jobs and to finish the ones in progress, as the server finishes its requests. A worker killed before it finishes loses nothing: its job is reclaimed and runs again, and the order of the two transactions makes running it again safe. The docs’ rule for the stop timeout of your process manager: more than twice the longest job’s `Timeout`, here 2 minutes, so more than 4.',
          ],
        },
      ],
    },
    {
      title: 'The Laravel side',
      blocks: [
        {
          text: [
            'Nothing changes. The client class and the polling job of [the Week 5 build day](L#34) call the same paths with the same key and get the same JSON, which is the whole point of keeping the API. Only `ANALYSIS_SERVICE_URL` points at the new app.',
            'What changes is on the Go side’s servers: two processes instead of one. `./app` serves and `./app queue:work` analyses; run both under your process manager, and scale them separately.',
          ],
        },
      ],
    },
    {
      title: 'What you wrote, and what you did not',
      blocks: [
        {
          table: [
            ['', 'Week 5 (`net/http`)', 'Week 6 (Laravel Go)'],
            ['Lines of Go you wrote (without tests)', '790', '467 in the files above, plus 10 in `bootstrap/app.go` and 1 in `migrations.go`'],
            ['Processes in production', 'one', 'two: the server and the worker'],
            ['A batch survives a crash because', 'resume at startup, written by hand', 'the job is a row until it has run'],
            ['Dependencies', '`pgx`, `errgroup`', '`go.laravel.com` v0.1.1, a beta, and everything it requires'],
            ['Someone else can change it if', 'they read your runner and shutdown code', 'they know Laravel'],
          ],
          after: [
            'Neither is the right answer everywhere. [The checkpoint](L#42) ends the course with when to pick which.',
          ],
        },
      ],
    },
  ],
  practice: {
    summary: 'Two databases; a retry for a failed batch',
    text: ['Read “Using more than one database” and “Transactions” in `database.md`, in the app’s bundled docs.'],
    blocks: [
      {
        title: 'Exercise: POST /api/batches/{batch}/retry',
        text: [
          'A batch that `failed` because the analysis API was down can be sent again with the same reference. Add a `retry` handler package: for a `failed` batch, set it back to `queued`, clear `error`, and dispatch `AnalyseBatch` again, all in one `db.Transaction`; answer 202. Any other status is a 409. Try it with `ANALYSIS_URL` pointing at a closed port, then at the stand-in API, and check the batch ends `done`.',
        ],
      },
    ],
  },
  next: 'Tomorrow: the Week 6 checkpoint: tests through the whole app, and when to choose net/http, Laravel Go or PHP Laravel.',
};
