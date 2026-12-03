// Week 6 · Day 4 · Laravel Go: a queued job with a model field, dispatching it, the worker, retries with
// backoff, a permanent failure, failed jobs, and concurrent queries with the task package.

import { curl } from './36-laravel-go.mjs';
import { MIGRATION_PROPERTIES, MIGRATION_BOOKINGS, MIGRATIONS, PROPERTY, BOOKING_REL, SEEDERS, HANDLERS } from './38-lg-models.mjs';

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');
const post = (path, body) => ['-s', '-i', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', body, `http://127.0.0.1:8080${path}`];

export const SERVICES = go`package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	// LaravelURL is the base URL of the PHP Laravel app that sends guests their reminders.
	LaravelURL string
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		LaravelURL: env.String("LARAVEL_URL", "http://127.0.0.1:8000"),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}`;

const JOB_1 = go`package jobs

import (
	"context"
	"fmt"

	"go.laravel.com/httpclient"

	"app/models"
	"app/services"
)

// SendReminder asks the Laravel app to remind a guest of their booking.
type SendReminder struct {
	Booking models.Booking ´queue:"model"´
	Channel string
}

func (j SendReminder) Handle(ctx context.Context) error {
	url := fmt.Sprintf("%s/api/bookings/%d/reminders", services.From(ctx).LaravelURL, j.Booking.ID)

	res, err := httpclient.JSON(map[string]string{"channel": j.Channel}).Post(ctx, url)
	if err != nil {
		return err
	}
	if res.Failed() {
		return fmt.Errorf("reminder for booking %d: Laravel answered %d: %s", j.Booking.ID, res.Status, res.Text())
	}

	return nil
}`;

const JOB_2 = go`package jobs

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/httpclient"
	"go.laravel.com/queue"

	"app/models"
	"app/services"
)

// SendReminder asks the Laravel app to remind a guest of their booking.
type SendReminder struct {
	Booking models.Booking ´queue:"model"´
	Channel string
}

func (SendReminder) JobOptions() queue.Options {
	return queue.Options{
		Tries:   3,
		Backoff: []time.Duration{time.Second, 2 * time.Second},
		Timeout: 30 * time.Second,
	}
}

func (j SendReminder) Handle(ctx context.Context) error {
	url := fmt.Sprintf("%s/api/bookings/%d/reminders", services.From(ctx).LaravelURL, j.Booking.ID)

	res, err := httpclient.JSON(map[string]string{"channel": j.Channel}).Post(ctx, url)
	if err != nil {
		return err
	}
	if res.Failed() {
		return fmt.Errorf("reminder for booking %d: Laravel answered %d: %s", j.Booking.ID, res.Status, res.Text())
	}

	return nil
}`;

export const JOB = go`package jobs

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/httpclient"
	"go.laravel.com/queue"

	"app/models"
	"app/services"
)

// SendReminder asks the Laravel app to remind a guest of their booking.
type SendReminder struct {
	Booking models.Booking ´queue:"model"´
	Channel string
}

func (SendReminder) JobOptions() queue.Options {
	return queue.Options{
		Tries:   3,
		Backoff: []time.Duration{time.Second, 2 * time.Second},
		Timeout: 30 * time.Second,
	}
}

func (j SendReminder) Handle(ctx context.Context) error {
	url := fmt.Sprintf("%s/api/bookings/%d/reminders", services.From(ctx).LaravelURL, j.Booking.ID)

	res, err := httpclient.JSON(map[string]string{"channel": j.Channel}).Post(ctx, url)
	if err != nil {
		return err
	}

	switch {
	case res.ClientError():
		// The same request will be refused again: retrying cannot help.
		return queue.Fail(fmt.Errorf("reminder for booking %d refused with %d: %s", j.Booking.ID, res.Status, res.Text()))
	case res.Failed():
		return fmt.Errorf("reminder for booking %d: Laravel answered %d", j.Booking.ID, res.Status)
	}

	return nil
}`;

export const JOBS = go`package jobs

var All = []any{
	SendReminder{},
}`;

export const REMINDERS = go`package reminders

import (
	"net/http"

	"go.laravel.com/model"
	"go.laravel.com/queue"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/jobs"
	"app/models"
)

type StoreReminder struct {
	Channel string ´json:"channel"´
}

func (f *StoreReminder) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Channel, rule.Required, rule.Max(20)),
	)
}

func Store(r *web.Request) *web.Response {
	booking, err := model.FromRoute[models.Booking](r, "booking")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[StoreReminder]()
	if err != nil {
		return web.Fail(err)
	}

	id, err := queue.Dispatch(r, jobs.SendReminder{Booking: booking, Channel: form.Channel})
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]queue.JobID{"job": id}).WithStatus(http.StatusAccepted)
}`;

const STATS = go`package stats

import (
	"context"

	"go.laravel.com/model"
	"go.laravel.com/task"
	"go.laravel.com/web"

	"app/models"
)

type Stats struct {
	Pending    int ´json:"pending"´
	Confirmed  int ´json:"confirmed"´
	Properties int ´json:"properties"´
}

func Show(r *web.Request) *web.Response {
	var stats Stats
	err := task.Run(r,
		func(ctx context.Context) (err error) {
			stats.Pending, err = model.Query[models.Booking]().WhereEq("status", models.Pending).Count(ctx)
			return err
		},
		func(ctx context.Context) (err error) {
			stats.Confirmed, err = model.Query[models.Booking]().WhereEq("status", models.Confirmed).Count(ctx)
			return err
		},
		func(ctx context.Context) (err error) {
			stats.Properties, err = model.Query[models.Property]().Count(ctx)
			return err
		},
	)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(stats)
}`;

const routes = withStats => go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/bookings"
	"app/handlers/reminders"${withStats ? '\n	"app/handlers/stats"' : ''}
)

func API(route *routing.Router, cfg *config.Config) {
	route.Resource("bookings", routing.Resource{
		Index: bookings.Index,
		Show:  bookings.Show,
		Store: bookings.Store,
	})
	route.Post("/bookings/{booking}/reminders", reminders.Store)${withStats ? '\n	route.Get("/stats", stats.Show)' : ''}
}`;
export const ROUTES = routes(false);
const ROUTES_STATS = routes(true);

export const BASE = {
  'database/migrations/2026_12_04_090000_create_properties_table.go': MIGRATION_PROPERTIES,
  'database/migrations/2026_12_04_090100_create_bookings_table.go': MIGRATION_BOOKINGS,
  'database/migrations/migrations.go': MIGRATIONS,
  'models/property.go': PROPERTY,
  'models/booking.go': BOOKING_REL,
  'database/seeders/seeders.go': SEEDERS,
  'handlers/bookings/bookings.go': HANDLERS,
  'services/services.go': SERVICES,
  'jobs/jobs.go': JOBS,
  'handlers/reminders/reminders.go': REMINDERS,
  'routes/api.go': ROUTES,
};
const app = (path, code, files, extra = {}) => ({ path, code, app: true, files: Object.fromEntries(Object.entries({ ...BASE, ...files }).filter(([p]) => p !== path)), ...extra });
const SEEDED = [['migrate'], ['db:seed']];
const worker = (requests, wait, env = {}, after = [['queue:failed']]) => ({
  env, setup: SEEDED, serve: { port: 8080, alongside: [['queue:work']], requests: [...requests, { wait }] }, after,
});

export default {
  description: 'Week 6, Day 4 of Go for PHP developers: Laravel Go queues and tasks. A job as a struct with a Handle method and a model field, queue.Dispatch, the queue:work worker, retries with Tries and Backoff, queue.Fail for a failure that retrying cannot fix, queue:failed, and several queries at once with task.Run.',
  practiceTime: '60 min',
  intro: [
    'Week 4 built a Go worker that a Laravel queue fed ([the worker lesson](L#27)), and Week 5 ran work in the background of a service and had to make it survive a restart ([the service lesson](L#34)). Laravel Go has a queue of its own, with the same shape as Laravel’s: jobs stored in the `jobs` table, a worker command, retries, and failed jobs.',
    'Today a job that asks the PHP Laravel app to send a guest a reminder, the ways it can fail, and the `task` package for work that must finish inside the request.',
  ],
  sections: [
    {
      title: 'A queued job',
      blocks: [
        {
          title: '1. A job is a struct with Handle',
          text: [
            'A job is a struct with a `Handle(ctx) error` method. Its exported fields are stored as JSON in the `jobs` table until a worker runs it, so a job carries data, never a connection or a client:',
          ],
          ...app('jobs/send_reminder.go', JOB_1, { 'jobs/send_reminder.go': JOB_1 }),
          after: [
            '`queue:"model"` stores only the booking’s ID; before `Handle` runs, the worker loads the row again, so the job works with fresh data, like Laravel’s `SerializesModels`. If the row is gone by then, the worker deletes the job without running it.',
            '`httpclient` is Laravel’s `Http` facade: `JSON(body).Post(ctx, url)` sends the request and reads the whole response. As with `net/http` ([the HTTP client lesson](L#24)), a 4xx or 5xx is a response, not an error, so `res.Failed()` is checked by hand. Returning an error fails the attempt.',
            '`laravel make:job SendReminder` writes the file and adds `SendReminder{}` to `jobs.All` in `jobs/jobs.go`; a job missing from that list cannot be dispatched.',
          ],
        },
        {
          title: '2. Where the job finds the Laravel app',
          text: ['The job reaches the URL through the services, from its `ctx`, the same way a handler does:'],
          ...app('services/services.go', SERVICES, { 'jobs/send_reminder.go': JOB_1 }),
          after: [
            'A job’s fields hold data; what lives as long as the app (a URL, a client, a key) comes from `services.From(ctx)`. The fallback is the stand-in PHP API on port 8000.',
          ],
        },
        {
          title: '3. Dispatching, and the worker',
          text: [
            'A handler validates, dispatches, and answers 202 with the job’s ID. A worker in another process runs the job, here `./app queue:work` next to the server:',
          ],
          ...app('handlers/reminders/reminders.go', REMINDERS, { 'jobs/send_reminder.go': JOB_1 }, {
            run: worker([post('/api/bookings/2/reminders', '{"channel":"email"}')], 4000, {}, []),
          }),
          after: [
            '`queue.Dispatch(r, job)` inserts the job into the `jobs` table (`QUEUE_CONNECTION=database` in `.env`) and returns its ID, a UUID. The request is done in milliseconds; the call to Laravel happens in the worker, which logged the job’s name and how long it took.',
            '`laravel dev` starts the server, a worker and Vite together. In production the worker is its own process, kept running by your process manager, as `php artisan queue:work` is.',
          ],
        },
      ],
    },
    {
      title: 'When a job fails',
      blocks: [
        {
          title: '4. Retries with backoff',
          text: [
            'By default a job that returns an error is tried **once**. A `JobOptions` method changes that, like a PHP job’s `$tries`, `$backoff` and `$timeout`:',
          ],
          ...app('jobs/send_reminder.go', JOB_2, {}, {
            run: worker([post('/api/bookings/2/reminders', '{"channel":"email"}')], 10000, { LARAVEL_URL: 'http://127.0.0.1:8001' }),
          }),
          after: [
            'Here `LARAVEL_URL` points at a port where nothing listens, so every attempt is a connection error. The worker logs each failed attempt as a warning with `retry_in`: 1 s after the first, 2 s after the second. After the third it is a failed job, and `queue:failed` lists it.',
            '`Timeout` ends the attempt’s `ctx` after 30 s. Go cannot stop a goroutine from outside, so the timeout works only because the HTTP call takes `ctx`: pass it to everything the job waits on.',
          ],
        },
        {
          title: '5. A failure that retrying cannot fix',
          text: [
            'The PHP app answers 422 for a channel it does not know. Sending the same request again gets the same 422, so retrying only delays the failure. `queue.Fail(err)` fails the job permanently, at once:',
          ],
          ...app('jobs/send_reminder.go', JOB, {}, {
            run: worker([post('/api/bookings/3/reminders', '{"channel":"fax"}')], 4000),
          }),
          after: [
            'One attempt, logged as an error with the body Laravel sent, then the failed-jobs table. The split is the rule of [the HTTP client lesson](L#24): retry what can succeed later (no connection, 5xx, 429), fail at once what cannot (the other 4xx).',
            '`queue:retry <id>` puts a failed job back on the queue once the cause is fixed, `queue:forget <id>` deletes it, and `queue:flush` deletes them all: the same commands as artisan.',
          ],
        },
      ],
    },
    {
      title: 'Tasks',
      blocks: [
        {
          title: '6. Several queries at once: task.Run',
          text: [
            'Not all work belongs on a queue. A response that needs three counts can run them at the same time. `task.Run` runs its functions concurrently and returns when all have, like `errgroup` ([the errgroup lesson](L#26)):',
          ],
          ...app('handlers/stats/stats.go', STATS, { 'jobs/send_reminder.go': JOB, 'routes/api.go': ROUTES_STATS }, {
            run: { env: { LOG_LEVEL: 'debug' }, setup: SEEDED, serve: { port: 8080, requests: [curl('/api/stats')] } },
          }),
          after: [
            'Each function writes only its own field, so they never touch the same variable. The log shows the three queries and their times, and the request’s total, which is close to the slowest query, not to the sum of the three.',
            'Pass each function’s `ctx`, not `r`: when one fails, `Run` returns its error and ends the others’ contexts, so their queries stop. A panic in a function comes back as an error, a 500, where a panic in a bare `go` goroutine ends the whole server.',
          ],
        },
        {
          title: '7. Which one to use',
          table: [
            ['Work', 'Use', 'Survives a crash or deploy?'],
            ['Part of this response, several at once', '`task.Run`, `task.Both`, `task.Map`', 'no need: the response waits for it'],
            ['After the response, nice to have (a cleanup, a ping)', '`r.Background(func(ctx) error)`', 'no: nothing retries it'],
            ['Must happen (a reminder, a charge, an email)', '`queue.Dispatch`', 'yes: it is a row in `jobs`'],
            ['A long process with waits and steps', 'a workflow ([the workflows lesson](L#40))', 'yes: each step is stored'],
          ],
          after: [
            'A bare `go` statement is on none of these lines. Its goroutine gets no application in its context unless you pass one, its panic kills the process, and the server’s shutdown does not wait for it: the problems [the service lesson](L#34) solved by hand.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'app/Jobs/SendReminder.php',
        lang: 'php',
        lint: true,
        code: String.raw`<?php

namespace App\Jobs;

use App\Models\Booking;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Http;

class SendReminder implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public array $backoff = [1, 2];

    public function __construct(public Booking $booking, public string $channel) {}

    public function handle(): void
    {
        $response = Http::post(config('services.laravel.url')."/api/bookings/{$this->booking->id}/reminders", [
            'channel' => $this->channel,
        ]);

        if ($response->clientError()) {
            $this->fail("Reminder refused with {$response->status()}");

            return;
        }

        $response->throw();
    }
}`,
        after: [
          'Almost line for line. The differences: PHP serializes the job with `serialize()`, Go stores its exported fields as JSON, and finds the job’s type by its name, `app/jobs.SendReminder`: rename or move the type and the jobs already in the table have nothing to run them, unless a `JobName()` method keeps the name stable. And there is no container: `handle()` in PHP can ask for services by type-hinting them, the Go job reads them from `ctx`.',
          'The worker is different underneath. `php artisan queue:work` runs one job at a time per process; a Go worker is one process that can run many jobs at once, each on its own goroutine, with `queue:work --concurrency=8`.',
        ],
      },
    ],
  },
  practice: {
    summary: 'The queues and tasks guides; a reminder the next day',
    text: ['Read “Creating jobs”, “Dispatching jobs”, “Retries and timeouts” and “Running the worker” in `queues.md`, and `tasks.md`, in the app’s bundled docs.'],
    blocks: [
      {
        title: 'Exercise: remind the day before',
        text: [
          'Change `reminders.Store` so the job runs at 18:00 UTC on the day before the check-in: find `queue.DelayUntil` in the docs. A check-in that is already past is a 422. Start a worker, dispatch for a booking with a check-in tomorrow, and read the `available_at` column of the job’s row in `jobs` with `psql` to see when it will run.',
        ],
      },
    ],
  },
  next: 'Tomorrow: workflows, a long process written as one function that survives restarts.',
};
