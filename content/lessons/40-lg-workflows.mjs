// Week 6 · Day 5 · Laravel Go workflows: a booking request that waits for the host's decision. Steps that
// run once, WaitWithin and Resume, StartOnce, the rules for Handle, a restart mid-run, and a timeout.

import { curl, starter } from './36-laravel-go.mjs';
import { MIGRATION_PROPERTIES, MIGRATION_BOOKINGS, PROPERTY, SEEDERS, HANDLERS } from './38-lg-models.mjs';
import { JOB, JOBS, REMINDERS } from './39-lg-queues-tasks.mjs';

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');
const post = (path, body) => ['-s', '-i', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', body, `http://127.0.0.1:8080${path}`];

export const MIGRATION_WORKFLOWS = go`package migrations

import (
	"context"

	"go.laravel.com/workflow"
)

func createWorkflowTables(ctx context.Context) error {
	return workflow.CreateTables(ctx)
}`;

export const MIGRATIONS = go`package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000002_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_04_090000_create_properties_table", Run: createPropertiesTable},
	{Name: "2026_12_04_090100_create_bookings_table", Run: createBookingsTable},
	{Name: "2026_12_04_090200_create_workflow_tables", Run: createWorkflowTables},
}`;

export const BOOTSTRAP = starter('bootstrap/app.go')
  .replace('\t"app/services"\n', '\t"app/services"\n\t"app/workflows"\n')
  .replace('\t\tJobs:      jobs.All,\n', '\t\tJobs:      jobs.All,\n\t\tWorkflows: workflows.All,\n');

export const BOOKING = go`package models

import (
	"time"

	"go.laravel.com/date"
)

type Status string

const (
	Pending   Status = "pending"
	Confirmed Status = "confirmed"
	Declined  Status = "declined"
)

type Booking struct {
	ID         int64     ´json:"id"´
	PropertyID int64     ´json:"property_id"´
	Guest      string    ´json:"guest"´
	Email      string    ´json:"email"´
	CheckIn    date.Date ´json:"check_in"´
	Nights     int       ´json:"nights"´
	Status     Status    ´json:"status" db:",default"´
	CreatedAt  time.Time ´json:"created_at"´
	UpdatedAt  time.Time ´json:"updated_at"´

	Property *Property ´json:"property,omitzero" model:"belongs_to"´
}`;

export const SERVICES = go`package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	// LaravelURL is the base URL of the PHP Laravel app that sends guests their messages.
	LaravelURL string
	// DecideWithinSeconds is how long a host has to answer a booking request.
	DecideWithinSeconds int
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		LaravelURL:          env.String("LARAVEL_URL", "http://127.0.0.1:8000"),
		DecideWithinSeconds: env.Int("BOOKING_DECIDE_WITHIN_SECONDS", 48*60*60),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}`;

export const WORKFLOW = go`package workflows

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/httpclient"
	"go.laravel.com/model"
	"go.laravel.com/workflow"

	"app/models"
	"app/services"
)

type Decision string

const (
	Approved Decision = "approved"
	Declined Decision = "declined"
)

// ConfirmBooking asks the host to approve a booking request, and waits for the answer.
type ConfirmBooking struct {
	BookingID           int64 ´json:"booking_id"´
	DecideWithinSeconds int   ´json:"decide_within_seconds"´
}

// DecisionToken names the wait for a booking's decision, so a handler can resume it.
func DecisionToken(bookingID int64) workflow.Token[Decision] {
	return workflow.Token[Decision](fmt.Sprintf("bookings.%d.decision", bookingID))
}

func (c ConfirmBooking) Handle(run *workflow.Run) (models.Status, error) {
	if err := run.Do("tell the guest we asked", c.message("received")); err != nil {
		return "", err
	}

	within := time.Duration(c.DecideWithinSeconds) * time.Second
	decision, decided, err := run.WaitWithin(DecisionToken(c.BookingID), within)
	if err != nil {
		return "", err
	}

	status := models.Confirmed
	if !decided || decision == Declined {
		status = models.Declined
	}

	if err := run.Do("save the status", c.save(status)); err != nil {
		return "", err
	}
	if err := run.Do("tell the guest the answer", c.message(string(status))); err != nil {
		return "", err
	}

	return status, nil
}

func (c ConfirmBooking) save(status models.Status) func(context.Context) error {
	return func(ctx context.Context) error {
		booking, err := model.Find[models.Booking](ctx, c.BookingID)
		if err != nil {
			return err
		}

		return model.Update(ctx, &booking, db.Values{"status": status})
	}
}

// message asks the Laravel app to email the guest, once: a retried step sends the same key.
func (c ConfirmBooking) message(kind string) func(context.Context) error {
	return func(ctx context.Context) error {
		url := fmt.Sprintf("%s/api/bookings/%d/reminders", services.From(ctx).LaravelURL, c.BookingID)
		_, err := httpclient.EnsureSuccessful().
			Header("Idempotency-Key", workflow.CurrentStep(ctx).Key).
			JSON(map[string]string{"channel": "email", "template": "booking." + kind}).
			Post(ctx, url)

		return err
	}
}`;

export const WORKFLOWS = go`package workflows

var All = []any{
	ConfirmBooking{},
}`;

export const CONFIRMATIONS = go`package confirmations

import (
	"fmt"
	"net/http"

	"go.laravel.com/model"
	"go.laravel.com/web"
	"go.laravel.com/workflow"

	"app/models"
	"app/services"
	"app/workflows"
)

func Store(r *web.Request) *web.Response {
	booking, err := model.FromRoute[models.Booking](r, "booking")
	if err != nil {
		return web.Fail(err)
	}

	key := fmt.Sprintf("bookings.%d.confirmation", booking.ID)
	started, err := workflow.StartOnce(r, key, workflows.ConfirmBooking{
		BookingID:           booking.ID,
		DecideWithinSeconds: services.From(r).DecideWithinSeconds,
	})
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]workflow.RunID{"run": started.ID}).WithStatus(http.StatusAccepted)
}`;

export const DECISIONS = go`package decisions

import (
	"net/http"

	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"
	"go.laravel.com/workflow"

	"app/models"
	"app/workflows"
)

type StoreDecision struct {
	Decision workflows.Decision ´json:"decision"´
}

func (f *StoreDecision) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Decision, rule.Required, rule.In(workflows.Approved, workflows.Declined)),
	)
}

func Store(r *web.Request) *web.Response {
	booking, err := model.FromRoute[models.Booking](r, "booking")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[StoreDecision]()
	if err != nil {
		return web.Fail(err)
	}

	resumed, err := workflow.Resume(r, workflows.DecisionToken(booking.ID), form.Decision)
	if err != nil {
		return web.Fail(err)
	}
	if resumed == workflow.ResumeNotFound {
		return web.Abortf(http.StatusConflict, "Booking %d is not waiting for a decision.", booking.ID)
	}

	return web.NoContent()
}`;

export const ROUTES = go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/bookings"
	"app/handlers/confirmations"
	"app/handlers/decisions"
	"app/handlers/reminders"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Resource("bookings", routing.Resource{
		Index: bookings.Index,
		Show:  bookings.Show,
		Store: bookings.Store,
	})
	route.Post("/bookings/{booking}/reminders", reminders.Store)
	route.Post("/bookings/{booking}/confirmation", confirmations.Store)
	route.Post("/bookings/{booking}/decision", decisions.Store)
}`;

export const BASE = {
  'database/migrations/2026_12_04_090000_create_properties_table.go': MIGRATION_PROPERTIES,
  'database/migrations/2026_12_04_090100_create_bookings_table.go': MIGRATION_BOOKINGS,
  'database/migrations/2026_12_04_090200_create_workflow_tables.go': MIGRATION_WORKFLOWS,
  'database/migrations/migrations.go': MIGRATIONS,
  'models/property.go': PROPERTY,
  'models/booking.go': BOOKING,
  'database/seeders/seeders.go': SEEDERS,
  'handlers/bookings/bookings.go': HANDLERS,
  'services/services.go': SERVICES,
  'jobs/jobs.go': JOBS,
  'jobs/send_reminder.go': JOB,
  'handlers/reminders/reminders.go': REMINDERS,
  'bootstrap/app.go': BOOTSTRAP,
  'workflows/workflows.go': WORKFLOWS,
  'workflows/confirm_booking.go': WORKFLOW,
  'handlers/confirmations/confirmations.go': CONFIRMATIONS,
  'handlers/decisions/decisions.go': DECISIONS,
  'routes/api.go': ROUTES,
};
const app = (path, extra = {}) => ({ path, code: BASE[path], app: true, files: Object.fromEntries(Object.entries(BASE).filter(([p]) => p !== path)), ...extra });
const SEEDED = [['migrate'], ['db:seed']];
const SHOW_RUN = [['workflow:show', '{{latest-workflow-run}}']];

export default {
  description: 'Week 6, Day 5 of Go for PHP developers: Laravel Go workflows. A booking request written as one Handle method: steps that run once and save their result, WaitWithin and Resume for the host’s decision, StartOnce, the rules that make Handle replayable, a run that survives a restart of every process, and a decision that times out.',
  practiceTime: '60 min',
  intro: [
    'A booking request at Nordic Stays is a process, not a request: email the guest that the host was asked, wait up to 48 hours for the host, save the answer, email the guest again. In PHP Laravel that is a chain of jobs, a `status` column, and a scheduled command that finds the requests nobody answered. In Laravel Go it can be one method.',
    'A **workflow** runs that method on the queue of [the queues lesson](L#39). Each step runs once and its result is saved; when the method has to wait, the run stops and uses no worker until it has something to do. Today the booking request, from start to answer, through a restart and a timeout.',
  ],
  sections: [
    {
      title: 'Setup',
      blocks: [
        {
          title: '1. The tables, and the list',
          text: [
            'Runs are stored in five tables that `workflow.CreateTables` creates, so they need a migration, listed after the bookings one:',
          ],
          ...app('database/migrations/2026_12_04_090200_create_workflow_tables.go'),
          after: [
            '`workflow_runs` holds each run, `workflow_steps` each step’s saved result, and the other three the waits, the values that resume them, and attributes. Like the queue, it is all rows in your Postgres.',
          ],
        },
        {
          title: '2. Registering the workflow',
          text: ['A workflow is found by its name when a worker advances it, so it is listed like a job, in `workflows.All`, and the list goes into `bootstrap/app.go`:'],
          ...app('bootstrap/app.go'),
          after: [
            'Two lines: the import and `Workflows: workflows.All`. `workflows/workflows.go` holds `var All = []any{ConfirmBooking{}}`. The booking model gets a third status, `Declined`.',
          ],
        },
      ],
    },
    {
      title: 'The workflow',
      blocks: [
        {
          title: '3. Handle: the whole process in one method',
          text: [
            'A workflow is a struct whose fields are its input, stored as JSON when the run starts. `Handle` receives the `*workflow.Run`, whose methods are the steps that survive:',
          ],
          ...app('workflows/confirm_booking.go'),
          after: [
            '`run.Do(name, fn)` runs `fn` once and saves that it succeeded under its name; `run.Step(name, fn)` does the same for a function that returns a value. A failing step is tried 3 times by default, 10 s and then a minute apart, without holding a worker during the wait.',
            '`run.WaitWithin(token, within)` suspends the run until another part of the app resumes the token with a `Decision`, or the time passes; `decided` says which. The token `bookings.2.decision` is a name, chosen so the decision handler can build the same one from the URL.',
            '`workflow.CurrentStep(ctx).Key` is the run’s ID plus the step’s name: the same on every try of that step. Sent as an `Idempotency-Key`, it lets the Laravel app recognise a retry of a message it already sent ([the service lesson](L#34) built the same idea with a client reference).',
          ],
        },
        {
          title: '4. The rules for Handle',
          text: [
            'Here is the part that is new. When the run wakes up, the worker calls `Handle` again **from the top**. Every step that already ran returns its saved result without running, and the first step that has not run, runs. So `Handle` must take the same path every time it reaches the same point:',
          ],
          table: [
            ['Rule', 'Because'],
            ['Every query and HTTP call goes inside a step', 'outside a step it runs again on every advance, and may return something different'],
            ['Branch only on the fields and on what steps and waits returned', '`time.Now()` or a random number outside a step is different on the next advance'],
            ['Each step has its own name', 'the name is how a saved result is found again'],
            ['Configuration goes into the fields at the start', 'a setting changed by a deploy must not change a run in flight'],
          ],
          after: [
            'The last rule is why `DecideWithinSeconds` is a field, set by the handler from the services, and not read from the services inside `Handle`. Laravel checks what it can (a reused step name, a wait’s token reused) and fails the run with an error that names the rule.',
          ],
        },
      ],
    },
    {
      title: 'Starting and resuming',
      blocks: [
        {
          title: '5. Starting a run once',
          text: [
            '`workflow.Start` saves the run and queues its first advance. A form submitted twice would start two runs, so the handler uses `StartOnce` with a key: while a run holds the key, starting again returns that run.',
          ],
          ...app('handlers/confirmations/confirmations.go'),
          after: [
            '`StartOnce` returns `started.ID`, the run’s ID, and `started.Outcome`, which says whether the run is new or already existed. The key is given up when the run completes, fails or is cancelled, so the same booking can be asked again later.',
          ],
        },
        {
          title: '6. Resuming it',
          text: ['The host’s answer arrives as a request. `workflow.Resume` delivers the value to the run that waits for the token:'],
          ...app('handlers/decisions/decisions.go', {
            run: {
              setup: SEEDED,
              serve: {
                port: 8080,
                alongside: [['queue:work']],
                requests: [
                  post('/api/bookings/2/confirmation', '{}'),
                  post('/api/bookings/2/confirmation', '{}'),
                  { wait: 3000 },
                  post('/api/bookings/2/decision', '{"decision":"approved"}'),
                  { wait: 4000 },
                  post('/api/bookings/2/decision', '{"decision":"approved"}'),
                ],
              },
              after: SHOW_RUN,
            },
          }),
          after: [
            'The two `confirmation` requests answer the **same** run ID: `StartOnce` saw the key. The worker advanced the run, sent the first message and suspended at the wait. The decision resumed it: 204. A second decision finds no run waiting for the token, so `ResumeNotFound` and a 409; a late double click cannot decide anything.',
            '`workflow:show` lists what the run did: three steps that ran once each, the wait and how long it took, the input, and the output `"confirmed"`, the value `Handle` returned. The worker log has two advances, one before the wait and one after it.',
            'A token is a name, not a secret: anyone who can reach this route can decide a booking. On the build day the route sits behind the API key of [the routes lesson](L#37).',
          ],
        },
        {
          title: '7. Through a restart',
          text: ['The same request, but while the run waits, the server and the worker both stop with Ctrl-C and start again, as in a deploy:'],
          ...app('handlers/decisions/decisions.go', {
            hideCode: true,
            run: {
              setup: SEEDED,
              serve: {
                port: 8080,
                alongside: [['queue:work']],
                requests: [
                  post('/api/bookings/2/confirmation', '{}'),
                  { wait: 3000 },
                  { restart: true },
                  post('/api/bookings/2/decision', '{"decision":"declined"}'),
                  { wait: 4000 },
                ],
              },
              after: SHOW_RUN,
            },
          }),
          after: [
            'Nothing in memory survived, and nothing needed to: the run, its first step and its wait are rows. The new worker took the resumed run, skipped the step that had already run (the message was not sent twice), and went on. This is what [the service lesson](L#34) had to build with a status column and a resume at startup.',
          ],
        },
        {
          title: '8. No answer in time',
          text: ['With `BOOKING_DECIDE_WITHIN_SECONDS=3` and no decision at all:'],
          ...app('handlers/decisions/decisions.go', {
            hideCode: true,
            run: {
              env: { BOOKING_DECIDE_WITHIN_SECONDS: '3' },
              setup: SEEDED,
              serve: { port: 8080, alongside: [['queue:work']], requests: [post('/api/bookings/2/confirmation', '{}'), { wait: 9000 }] },
              after: SHOW_RUN,
            },
          }),
          after: [
            '`workflow:show` lists the wait as completed after 3 s with no value: `WaitWithin` returned `decided` false, so the booking was declined and the guest told, with no scheduled command looking for old requests. The timeout is a delayed job on the queue, so it needs a running worker; a worker that was down at that moment picks it up when it starts.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'app/Jobs/AskHost.php',
        lang: 'php',
        lint: true,
        code: String.raw`<?php

namespace App\Jobs;

use App\Models\Booking;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

// Step 1 of 3. Step 2 is the host's request to /decision, which updates the status
// and dispatches NotifyGuest. Step 3 is a scheduled command that declines every
// pending booking older than 48 hours and dispatches NotifyGuest for each.
class AskHost implements ShouldQueue
{
    use Queueable;

    public function __construct(public Booking $booking) {}

    public function handle(): void
    {
        $this->booking->update(['status' => 'awaiting_host']);
        NotifyGuest::dispatch($this->booking, 'received');
    }
}`,
        after: [
          'The PHP version spreads one process over a job, a controller, a scheduled command and a `status` column whose values are the states. Each piece is simple; the process exists only in your head and in the comments. Laravel Go’s workflow keeps it in one method that reads in order, and stores the state for you.',
          'The price is the rules of section 4: `Handle` is replayed, so it must be deterministic, and a change to a workflow with runs in flight needs care (rename a step and its runs run it again). PHP Laravel has no workflows in the framework itself; the Durable Workflow package (formerly Laravel Workflow) adds them on Laravel’s queues.',
        ],
      },
    ],
  },
  practice: {
    summary: 'The workflows guide; a reminder before check-in',
    text: ['Read `workflows.md` in the app’s bundled docs: “Steps”, “Rules for Handle”, “Sleeping”, and “Waiting and resuming”.'],
    blocks: [
      {
        title: 'Exercise: remind the guest',
        text: [
          'After a confirmed booking, make the workflow sleep until 09:00 UTC on the day before the check-in with `run.SleepUntil`, then send a reminder step. Compute the time from the booking’s `check_in` **inside a step** (`run.Step("reminder time", …)`), not in `Handle` directly: which rule of section 4 would the other way break? Test it with a check-in tomorrow and a running worker, and read `workflow:show` while it sleeps.',
        ],
      },
    ],
  },
  next: 'Tomorrow: the build day: the analysis service of Week 5, on Laravel Go.',
};
