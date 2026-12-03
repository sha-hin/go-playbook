// Week 6 · Day 7 · Checkpoint: Laravel Go's test client against the bookings app of this week (HTTP and
// database, a fake queue, a job attempt with a fake HTTP client, a workflow run), two bugs the tests
// catch, and when to choose net/http, Laravel Go or PHP Laravel.

import { starter } from './36-laravel-go.mjs';
import { BASE, WORKFLOW } from './40-lg-workflows.mjs';
import { JOB } from './39-lg-queues-tasks.mjs';
import { HANDLERS } from './38-lg-models.mjs';

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const imports = list => list.map(i => (i ? `\t"${i}"` : '')).join('\n');

const HELPER = go`// pendingBooking stores a property and one pending booking in the test's database.
func pendingBooking(t *testing.T, client *laraveltest.Client) models.Booking {
	t.Helper()
	property := models.Property{Name: "Fjord Cabin", City: "Bergen"}
	if err := model.Create(client.Context(), &property); err != nil {
		t.Fatal(err)
	}
	booking := models.Booking{
		PropertyID: property.ID,
		Guest:      "Omar",
		Email:      "omar@example.com",
		CheckIn:    date.Date{Year: 2027, Month: time.February, Day: 2},
		Nights:     7,
	}
	if err := model.Create(client.Context(), &booking); err != nil {
		t.Fatal(err)
	}
	return booking
}`;

const HTTP_TESTS = go`func TestStoringABookingSavesItAsPending(t *testing.T) {
	client := tests.New(t)
	property := pendingBooking(t, client).PropertyID

	client.PostJSON("/api/bookings", map[string]any{
		"property_id": property,
		"guest":       "Ali",
		"email":       "Ali@Example.com",
		"check_in":    "2027-03-01",
		"nights":      2,
	}).AssertCreated().AssertJSONPath("data.status", "pending")

	client.AssertDatabaseHas("bookings", db.Values{"guest": "Ali", "email": "ali@example.com", "status": "pending"})
}

func TestABookingWithWrongValuesIsRefused(t *testing.T) {
	client := tests.New(t)

	client.PostJSON("/api/bookings", map[string]any{
		"property_id": 999,
		"guest":       "",
		"email":       "nope",
		"check_in":    "2027-02-30",
		"nights":      31,
	}).AssertUnprocessable().AssertInvalid("property_id", "guest", "email", "check_in", "nights")

	client.AssertDatabaseEmpty("bookings")
}`;

const QUEUE_TEST = go`func TestAReminderIsQueuedForTheBooking(t *testing.T) {
	client := tests.New(t)
	queued := queuetest.New(client)
	booking := pendingBooking(t, client)

	client.PostJSON(fmt.Sprintf("/api/bookings/%d/reminders", booking.ID), map[string]any{"channel": "email"}).
		AssertAccepted()

	queued.AssertPushed(func(job queuetest.Job[jobs.SendReminder]) bool {
		return job.Job.Booking.ID == booking.ID && job.Job.Channel == "email"
	})
}`;

const JOB_TEST = go`func TestARefusedReminderFailsWithoutRetrying(t *testing.T) {
	client := tests.New(t)
	laravel := httpclienttest.New(client).Respond("*/reminders", httpclienttest.JSON(map[string]string{
		"message": "The selected channel is invalid.",
	}).WithStatus(422))
	booking := pendingBooking(t, client)

	result := client.Attempt(jobs.SendReminder{Booking: booking, Channel: "fax"}).AssertFailed()
	if result.Retryable {
		t.Error("a reminder Laravel refused with 422 would be retried; it must fail at once")
	}

	laravel.AssertSentCount(1)
}`;

const WORKFLOW_TESTS = go`func TestAnApprovedBookingIsConfirmed(t *testing.T) {
	client := tests.New(t)
	laravel := httpclienttest.New(client)
	booking := pendingBooking(t, client)
	token := workflows.DecisionToken(booking.ID)

	run := workflowtest.Start(client, workflows.ConfirmBooking{BookingID: booking.ID, DecideWithinSeconds: 3600})
	run.AssertWaitingFor(token)

	run.Resume(token, workflows.Approved).AssertCompletedWith(models.Confirmed)
	client.AssertDatabaseHas("bookings", db.Values{"id": booking.ID, "status": "confirmed"})
	laravel.AssertSentCount(2)
}

func TestABookingNobodyAnsweredIsDeclined(t *testing.T) {
	client := tests.New(t)
	httpclienttest.New(client)
	booking := pendingBooking(t, client)

	run := workflowtest.Start(client, workflows.ConfirmBooking{BookingID: booking.ID, DecideWithinSeconds: 3600})
	client.Travel(time.Hour + time.Minute)
	run.Advance().AssertCompletedWith(models.Declined)

	client.AssertDatabaseHas("bookings", db.Values{"id": booking.ID, "status": "declined"})
}`;

const testFile = (std, laravel, app, parts) => go`package feature_test

import (
${imports(std)}

${imports(laravel)}

${imports(app)}
)

${parts.join('\n\n')}`;

const T1 = testFile(['testing', 'time'], ['go.laravel.com/date', 'go.laravel.com/db', 'go.laravel.com/laraveltest', 'go.laravel.com/model'], ['app/models', 'app/tests'], [HELPER, HTTP_TESTS]);
const T2 = testFile(['fmt', 'testing', 'time'], ['go.laravel.com/date', 'go.laravel.com/db', 'go.laravel.com/laraveltest', 'go.laravel.com/model', 'go.laravel.com/queuetest'], ['app/jobs', 'app/models', 'app/tests'], [HELPER, HTTP_TESTS, QUEUE_TEST]);
const T3 = testFile(['fmt', 'testing', 'time'], ['go.laravel.com/date', 'go.laravel.com/db', 'go.laravel.com/httpclienttest', 'go.laravel.com/laraveltest', 'go.laravel.com/model', 'go.laravel.com/queuetest'], ['app/jobs', 'app/models', 'app/tests'], [HELPER, HTTP_TESTS, QUEUE_TEST, JOB_TEST]);
export const TESTS = testFile(['fmt', 'testing', 'time'], ['go.laravel.com/date', 'go.laravel.com/db', 'go.laravel.com/httpclienttest', 'go.laravel.com/laraveltest', 'go.laravel.com/model', 'go.laravel.com/queuetest', 'go.laravel.com/workflowtest'], ['app/jobs', 'app/models', 'app/tests', 'app/workflows'], [HELPER, HTTP_TESTS, QUEUE_TEST, JOB_TEST, WORKFLOW_TESTS]);

const TEST_PATH = 'tests/feature/bookings_test.go';
const testBlock = (code, files = {}, test = { args: ['-v', './tests/feature'] }, extra = {}) => ({
  path: TEST_PATH,
  code,
  app: true,
  remove: ['tests/feature/api_test.go'],
  files: { ...BASE, ...files },
  test,
  ...extra,
});

// The two bugs.
const HANDLERS_NO_LOWERCASE = HANDLERS.replace('´json:"email" transform:"lowercase"´'.replaceAll('´', '`'), '´json:"email"´'.replaceAll('´', '`'));
const JOB_RETRIES_422 = JOB.replace(go`	switch {
	case res.ClientError():
		// The same request will be refused again: retrying cannot help.
		return queue.Fail(fmt.Errorf("reminder for booking %d refused with %d: %s", j.Booking.ID, res.Status, res.Text()))
	case res.Failed():
		return fmt.Errorf("reminder for booking %d: Laravel answered %d", j.Booking.ID, res.Status)
	}`, go`	if res.Failed() {
		return fmt.Errorf("reminder for booking %d: Laravel answered %d: %s", j.Booking.ID, res.Status, res.Text())
	}`);
if (HANDLERS_NO_LOWERCASE === HANDLERS || JOB_RETRIES_422 === JOB) throw new Error('42-checkpoint-6: a bug variant did not apply');

export default {
  description: 'Week 6 checkpoint for Go beginners coming from PHP: Laravel Go’s test client through the whole app (HTTP and the database, a fake queue, a job attempt with a fake HTTP client, a workflow resumed and timed out in a test), two bugs the tests catch, and when to choose net/http, Laravel Go or PHP Laravel.',
  practiceTime: '2 h',
  intro: [
    'Every request this week was tried by hand. [The Week 5 checkpoint](L#35) built its own test database and fakes for the same reason this one does not need to: Laravel Go’s `laraveltest` gives each test a fresh database, fakes for the queue and the HTTP client, and a way to run a job or a workflow inside the test.',
    'Then two bugs that pass a code review and fail a test, and the question the whole course leads to: for the next service, which of the three tools?',
  ],
  sections: [
    {
      title: 'Tests through the whole app',
      blocks: [
        {
          title: '1. tests.New',
          text: ['Every new app has `tests/tests.go`. Each test calls `tests.New(t)` and gets a client for an app built from the same `bootstrap.Options` as `main.go`:'],
          path: 'tests/tests.go',
          app: true,
          files: BASE,
          code: starter('tests/tests.go'),
          after: [
            'The overrides make a test fast and alone: the cache and the sessions in memory, `QUEUE_CONNECTION=sync`, which runs a dispatched job at once, and `WORKFLOW_STORE=memory`. `laraveltest.RefreshDatabase` gives each test package its own copy of the database, named after `DATABASE_URL` (`laravel_test_1`, …), migrated once and kept between runs, and runs each test in a transaction that is rolled back at the end.',
            'One consequence from the docs: ids keep counting across tests, because a rollback does not reset a sequence. Assert the ids the app returns, never `1`.',
          ],
        },
        {
          title: '2. The starter’s own test',
          text: ['The first `go test ./...` of this week’s app fails, and not in code of yours:'],
          path: 'tests/feature/api_test.go',
          app: true,
          files: BASE,
          code: starter('tests/feature/api_test.go'),
          test: { args: ['./...'], exit: 1 },
          after: [
            'The starter tested `/api/version`, and [the routes lesson](L#37) replaced the `API` function that registered it. The test is right that the route is gone; delete the test with the route, or keep the route. From here on, `api_test.go` is deleted.',
          ],
        },
        {
          title: '3. A request, and the database',
          text: [
            '`client.PostJSON` sends the request through the whole app (middleware, validation, handler) without a port. The assertions chain, and each one reports what it expected and the response it got:',
          ],
          ...testBlock(T1),
          after: [
            '`pendingBooking` writes through `client.Context()`, the test’s own transaction, so the rows exist for the requests and vanish when the test ends. `AssertDatabaseHas` checks the stored email is lowercase, which only the `transform` tag guarantees ([the routes lesson](L#37)). `AssertInvalid` names the fields that must have failed, and `AssertDatabaseEmpty` that nothing was stored anyway.',
            '`TestTheWelcomePageRenders` is the starter’s other test. Its warning says the frontend was never built (`npm run build`), which an API-only app can ignore.',
          ],
        },
        {
          title: '4. A fake queue',
          text: ['`queuetest.New(client)` records dispatched jobs instead of running them:'],
          ...testBlock(T2),
          after: [
            'The match function receives each pushed `SendReminder` with its fields. The fake stores and reads back each job as the queue would, so a job the queue could not store would fail here, not in production.',
          ],
        },
        {
          title: '5. A job, with a fake HTTP client',
          text: [
            '`client.Attempt(job)` runs one attempt of a job, as a worker would; `httpclienttest.New(client)` answers the app’s HTTP calls without the network. Here the fake Laravel app refuses the channel:',
          ],
          ...testBlock(T3),
          after: [
            '`AssertFailed` checks that the attempt failed. `Retryable` says whether a worker would try it again, which is the rule of [the queues lesson](L#39): a 422 must fail at once. `AssertSentCount(1)` checks the job made exactly one call.',
          ],
        },
        {
          title: '6. A workflow, resumed and timed out',
          text: [
            '`workflowtest.Start` runs a workflow until it completes or suspends. `Resume` delivers a decision; `client.Travel` moves the app’s clock, and `Advance` wakes the run as a worker would:',
          ],
          ...testBlock(TESTS),
          after: [
            'The 48-hour wait of [the workflows lesson](L#40) is tested in milliseconds: no sleeping, no worker, no real Laravel app. `AssertCompletedWith` checks the value `Handle` returned, and the database assertion checks the step that saved it really ran.',
          ],
        },
      ],
    },
    {
      title: 'Two bugs the tests catch',
      blocks: [
        {
          title: '7. “The email is lowercased by Laravel anyway”',
          text: ['A clean-up removes `transform:"lowercase"` from `StoreBooking`, because the PHP app lowercases emails before it calls the API:'],
          ...testBlock(TESTS, { 'handlers/bookings/bookings.go': HANDLERS_NO_LOWERCASE }, { args: ['./tests/feature'], exit: 1 }, { hideCode: true }),
          after: [
            '`AssertDatabaseHas` lists the first rows of the table when it fails, and the second row shows what happened: `Ali@Example.com`. The PHP app is not the only client of an API, and a unique index on `email` would treat the two spellings as two guests.',
          ],
        },
        {
          title: '8. “One error branch is enough”',
          text: ['Someone simplifies `SendReminder`: every failed response returns an error, and the `Tries` setting handles the rest:'],
          ...testBlock(TESTS, { 'jobs/send_reminder.go': JOB_RETRIES_422 }, { args: ['./tests/feature'], exit: 1 }, { hideCode: true }),
          after: [
            'The attempt still fails, so `AssertFailed` alone would pass. `Retryable` is true now: in production the 422 would be sent twice more, a few seconds apart, before the job gave up. The test names the rule, so the next simplification cannot remove it quietly.',
          ],
        },
      ],
    },
    {
      title: 'Which one, for the next service',
      blocks: [
        {
          table: [
            ['', '`net/http` (Week 5)', 'Laravel Go (Week 6)', 'PHP Laravel'],
            ['Best for', 'a small, sharp service: one job, few routes, no admin pages', 'a Go service that needs queues, a database and tests, kept by a Laravel team', 'the product: pages, users, billing, everything the business changes every week'],
            ['You write', 'routing, errors, background work, shutdown', 'the rules; the framework does the plumbing', 'the rules, with the largest ecosystem'],
            ['Runs as', 'one binary', 'one binary, as server and as worker', 'PHP-FPM, a web server, queue workers'],
            ['Dependencies', 'the standard library, plus what you choose', '`go.laravel.com`, a beta before 1.0', 'Composer packages'],
            ['Risk', 'you own every line', 'APIs may change before 1.0: pin the version, read its `UPGRADE.md`', 'performance for CPU-heavy work'],
          ],
          after: [
            'For this course’s jobs: the CSV converter and logstat stay plain Go programs. The analysis service fits Laravel Go well, because Laravel developers will maintain it and it lives on a queue. The PHP app stays PHP. Laravel Go is a beta: what a 1.0 changes is unknown today, so a service built on it pins `go.laravel.com` to an exact version, as this week pinned v0.1.1.',
          ],
        },
      ],
    },
    {
      title: 'The Week 6 exit check',
      blocks: [
        {
          table: [
            ['Check', 'How'],
            ['Every feature has a test that goes through HTTP', '`go test ./...`, against the `_test` copies of your database'],
            ['Jobs are tested as attempts, workflows as runs', '`client.Attempt`, `workflowtest.Start`, no worker and no sleeping'],
            ['No test calls a real service', '`httpclienttest.New` in every test whose code sends a request'],
            ['`APP_DEBUG=false` and a real `APP_KEY` in production', 'Read the production environment, not `.env`'],
            ['The worker runs beside the server, and stops gracefully', 'Your process manager starts `./app queue:work`, with a stop timeout over twice the longest job’s `Timeout`'],
            ['`gofmt -l .`, `go vet ./...` and `staticcheck ./...` print nothing', 'Run all three'],
          ],
        },
      ],
    },
  ],
  php: {
    title: 'Coming from Laravel’s feature tests',
    blocks: [
      {
        path: 'tests/Feature/BookingTest.php',
        lang: 'php',
        lint: true,
        code: String.raw`<?php

namespace Tests\Feature;

use App\Jobs\SendReminder;
use App\Models\Booking;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class BookingTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_reminder_is_queued_for_the_booking(): void
    {
        Queue::fake();
        $booking = Booking::factory()->create();

        $this->postJson("/api/bookings/{$booking->id}/reminders", ['channel' => 'email'])->assertAccepted();

        Queue::assertPushed(SendReminder::class, fn ($job) => $job->booking->is($booking) && $job->channel === 'email');
    }
}`,
        after: [
          'The same test, almost word for word: `RefreshDatabase`, `postJson`, `assertAccepted`, `Queue::fake()` and `assertPushed` with a callback. The Go version has no `Queue` facade with global state: `queuetest.New(client)` fakes the queue of that one test’s app, which is why Go tests can run in parallel with `t.Parallel()`.',
        ],
      },
    ],
  },
  next: 'Next: what this week left out is in the module’s own `docs/` folder, matched to the version you installed: authentication, mail, events, the scheduler, and Inertia pages.',
};

export { WORKFLOW };
