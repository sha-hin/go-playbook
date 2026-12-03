// Week 6 · Day 2 · Laravel Go: resource routes, route parameters, query strings (lenient and strict),
// validation of a JSON body into a struct, and a middleware with a setting from .env.

import { curl } from './36-laravel-go.mjs';

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const post = (path, body, ...extra) => ['-s', '-i', '-X', 'POST', '-H', 'Content-Type: application/json', ...extra, '-d', body, `http://127.0.0.1:8080${path}`];

const HEAD = (imports) => go`package bookings

import (
${imports}
)

type Booking struct {
	ID      int64     ´json:"id"´
	Guest   string    ´json:"guest"´
	Email   string    ´json:"email"´
	CheckIn date.Date ´json:"check_in"´
	Nights  int       ´json:"nights"´
	Status  string    ´json:"status"´
}

var all = []Booking{
	{ID: 5521, Guest: "Lina", Email: "lina@example.com", CheckIn: date.Date{Year: 2027, Month: time.January, Day: 14}, Nights: 3, Status: "confirmed"},
	{ID: 5522, Guest: "Omar", Email: "omar@example.com", CheckIn: date.Date{Year: 2027, Month: time.February, Day: 2}, Nights: 7, Status: "pending"},
}`;

const SHOW = go`func Show(r *web.Request) *web.Response {
	id, err := r.PathInt("booking")
	if err != nil {
		return web.Fail(err)
	}

	for _, b := range all {
		if b.ID == id {
			return web.JSON(map[string]Booking{"data": b})
		}
	}

	return web.Abortf(http.StatusNotFound, "No booking %d.", id)
}`;

const BOOKINGS_1 = go`${HEAD(`	"net/http"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/web"`)}

func Index(r *web.Request) *web.Response {
	return web.JSON(map[string][]Booking{"data": all})
}

${SHOW}`;

const BOOKINGS_2 = go`${HEAD(`	"net/http"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"`)}

type Filters struct {
	Status string ´json:"status"´
}

func (f *Filters) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Status, rule.In("pending", "confirmed")),
	)
}

func Index(r *web.Request) *web.Response {
	filters, err := r.Query[Filters]()
	if err != nil {
		return web.Fail(err)
	}

	matching := []Booking{}
	for _, b := range all {
		if filters.Status == "" || b.Status == filters.Status {
			matching = append(matching, b)
		}
	}

	return web.JSON(map[string][]Booking{"data": matching})
}

${SHOW}`;

const STRICT_INDEX = go`type Filters struct {
	Status string ´json:"status"´
}

func Index(r *web.Request) *web.Response {
	filters, err := r.Query[Filters]()
	if err != nil {
		return web.Fail(err)
	}

	failed, err := validation.Validate(r, &filters,
		rule.Field(&filters.Status, rule.In("pending", "confirmed")),
	)
	if err != nil {
		return web.Fail(err)
	}
	if len(failed) > 0 {
		return web.InvalidErrors(failed)
	}

	matching := []Booking{}
	for _, b := range all {
		if filters.Status == "" || b.Status == filters.Status {
			matching = append(matching, b)
		}
	}

	return web.JSON(map[string][]Booking{"data": matching})
}`;

const BOOKINGS_3 = go`${HEAD(`	"net/http"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"`)}

${STRICT_INDEX}

${SHOW}`;

export const BOOKINGS_4 = go`${HEAD(`	"net/http"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"`)}

${STRICT_INDEX}

${SHOW}

type StoreBooking struct {
	Guest   string    ´json:"guest"´
	Email   string    ´json:"email" transform:"lowercase"´
	CheckIn date.Date ´json:"check_in"´
	Nights  int       ´json:"nights"´
}

func (f *StoreBooking) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Guest, rule.Required, rule.Max(100)),
		rule.Field(&f.Email, rule.Required, rule.Email),
		rule.Field(&f.CheckIn, rule.Required),
		rule.Field(&f.Nights, rule.Required, rule.Min(1), rule.Max(30)),
	)
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreBooking]()
	if err != nil {
		return web.Fail(err)
	}

	booking := Booking{
		Guest:   form.Guest,
		Email:   form.Email,
		CheckIn: form.CheckIn,
		Nights:  form.Nights,
		Status:  "pending",
	}

	return web.Created(map[string]Booking{"data": booking})
}`;

const ROUTES_1 = go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/bookings"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Resource("bookings", routing.Resource{
		Index: bookings.Index,
		Show:  bookings.Show,
	})
}`;

const ROUTES_2 = go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/handlers/bookings"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Resource("bookings", routing.Resource{
		Index: bookings.Index,
		Show:  bookings.Show,
		Store: bookings.Store,
	})
}`;

export const ROUTES_3 = go`package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"app/apikeys"
	"app/handlers/bookings"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Middleware(apikeys.Required{}).Resource("bookings", routing.Resource{
		Index: bookings.Index,
		Show:  bookings.Show,
		Store: bookings.Store,
	})
}`;

export const SERVICES = go`package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	// APIKey is the key that callers of the bookings API send as a Bearer token.
	APIKey string
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		APIKey: env.String("NORDIC_API_KEY", ""),
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}`;

export const APIKEYS = go`package apikeys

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
	if key == "" {
		return web.Fail(errors.New("apikeys: NORDIC_API_KEY is not set"))
	}

	sent, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || subtle.ConstantTimeCompare([]byte(sent), []byte(key)) != 1 {
		return web.Abort(http.StatusUnauthorized)
	}

	return next(r)
}`;

export const API_KEY = 'nordic-local-key';
const bearer = ['-H', `Authorization: Bearer ${API_KEY}`];
const SETUP = [['migrate']];

const GOOD = '{"guest":"Sara","email":"Sara@Example.COM","check_in":"2027-03-01","nights":2}';

export default {
  description: 'Week 6, Day 2 of Go for PHP developers: Laravel Go routes and input. Resource routes, PathInt and Abortf, query strings with r.Query (lenient by design) and a strict check, a JSON body validated into a struct with rules like a Form Request, 422 in Laravel’s shape, and a middleware that reads a key from .env.',
  practiceTime: '60 min',
  intro: [
    'Week 5 wrote every piece of request handling by hand: matching routes ([the routing lesson](L#29)), decoding and checking JSON ([the JSON lesson](L#30)), and a middleware for an API key ([the middleware lesson](L#32)). Today Laravel Go does the same three jobs for the bookings API of Nordic Stays.',
    'Each section shows what the framework decides for you, including one place where its choice is not the one an API wants.',
  ],
  sections: [
    {
      title: 'Routes',
      blocks: [
        {
          title: '1. A resource',
          text: [
            '`route.Resource` registers the conventional routes for the handlers you give it, like `Route::apiResource`. A field you leave out gets no route. The handlers are in `handlers/bookings`, shown in the next section.',
          ],
          path: 'routes/api.go',
          app: true,
          files: { 'handlers/bookings/bookings.go': BOOKINGS_1 },
          code: ROUTES_1,
          run: { commands: [['route:list', '--path=api']] },
          after: [
            'Each route gets its conventional name, `bookings.index` and `bookings.show`, and the parameter is the singular of the resource’s name: `{booking}`. The starter’s `/version` route is gone because this `API` function no longer registers it.',
          ],
        },
        {
          title: '2. A route parameter, and a 404 of your own',
          text: [
            'The handlers. The bookings are a fixed list for now; [the models lesson](L#38) moves them into Postgres.',
          ],
          path: 'handlers/bookings/bookings.go',
          app: true,
          files: { 'routes/api.go': ROUTES_1 },
          code: BOOKINGS_1,
          run: { setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings/5522'), curl('/api/bookings/9999'), curl('/api/bookings/abc')] } },
          after: [
            '`r.PathInt("booking")` parses the parameter into an `int64`. When it is not a number, the error it returns is a 404, so `web.Fail(err)` answers like a route that does not exist: what `strconv.ParseInt` and a hand-written 404 did in [the routing lesson](L#29).',
            '`web.Abortf(status, format, args…)` answers with a status and a message, here a 404 that names the booking. In PHP it is `abort(404, "No booking $id.")`. `date.Date` from `go.laravel.com/date` is a calendar day with no time or zone, written as `2027-02-02` in JSON.',
          ],
        },
      ],
    },
    {
      title: 'Input',
      blocks: [
        {
          title: '3. The query string, read into a struct',
          text: [
            '`r.Query[Filters]()` reads the query string into a struct by its `json` tags. A `Rules` method gives the fields their rules: `validation.For` lists them, and `rule.Field(&f.Status, …)` points at the field itself, so a misspelled field is a compile error instead of a rule that never runs.',
          ],
          path: 'handlers/bookings/bookings.go',
          app: true,
          files: { 'routes/api.go': ROUTES_1 },
          code: BOOKINGS_2,
          run: { setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings?status=pending'), curl('/api/bookings?status=deleted')] } },
          after: [
            '`?status=pending` filters. `?status=deleted` does not fail: it returns **every** booking. That is the framework’s documented choice for query strings: for an optional field, `r.Query` drops a value that breaks a rule and keeps the zero value, so a stale bookmark still opens the page.',
            'For a page that is kind. For an API it is a silent failure: a client with a typo in a filter gets the wrong rows and a 200, and never finds out.',
          ],
        },
        {
          title: '4. A strict query string',
          text: [
            'Without a `Rules` method, `r.Query` only reads the values. `validation.Validate(r, &filters, rules…)` then checks them, and `web.InvalidErrors` answers the failures the way failed validation always is answered:',
          ],
          path: 'handlers/bookings/bookings.go',
          app: true,
          files: { 'routes/api.go': ROUTES_1 },
          code: BOOKINGS_3,
          run: { setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings?status=deleted'), curl('/api/bookings?status=pending')] } },
          after: [
            'Now a status that is not one of the two is a 422 in Laravel’s shape, and a missing one still lists everything, because `In` skips a field that is empty. `Validate` returns two things: `failed`, the fields that broke a rule, and `err`, which means a rule could not run at all (a database rule whose query failed), a server error.',
          ],
        },
        {
          title: '5. A JSON body, validated: the Form Request',
          text: [
            '`r.Validate[StoreBooking]()` fills the struct from the body and runs its rules. The struct and its `Rules` method are a Form Request’s `rules()`, typed:',
          ],
          path: 'handlers/bookings/bookings.go',
          app: true,
          files: { 'routes/api.go': ROUTES_2 },
          code: BOOKINGS_4,
          run: {
            setup: SETUP,
            serve: {
              port: 8080,
              requests: [
                post('/api/bookings', GOOD),
                post('/api/bookings', '{"guest":"","email":"nope","check_in":"2027-02-30","nights":"two"}'),
                post('/api/bookings', '{"guest":"Sara",'),
              ],
            },
          },
          after: [
            'The good booking is a **201** from `web.Created`. Its email arrived as `Sara@Example.COM` and was stored lowercase: the `transform:"lowercase"` tag runs while the body is read, before the rules. `id` is 0 because nothing has saved it yet.',
            'The bad one is a 422 with every field’s message, the exact JSON a Laravel 422 has. The types are rules too: `"two"` is not an `int`, and `2027-02-30` is not a `date.Date`. A body that is not JSON at all is a 400 before your handler runs. That is the whole of [the JSON lesson](L#30), with the limits and the error shapes chosen for you.',
          ],
        },
        {
          title: '6. Only the fields the struct names',
          text: ['The same handler, with a client that sends fields it should not:'],
          path: 'handlers/bookings/bookings.go',
          app: true,
          hideCode: true,
          files: { 'routes/api.go': ROUTES_2 },
          code: BOOKINGS_4,
          run: { setup: SETUP, serve: { port: 8080, requests: [post('/api/bookings', '{"guest":"Sara","email":"sara@example.com","check_in":"2027-03-01","nights":2,"id":1,"status":"confirmed"}')] } },
          after: [
            '`id` and `status` are not in `StoreBooking`, so they never reach the handler, and `Store` sets `Status` itself. Copying each field from the form into the `Booking` by hand is the point: the struct literal is the list of what a client may set, Laravel’s `$fillable` checked by the compiler. Do not validate into the model’s own struct, or a client may set every field of it.',
            'Unknown fields are ignored without a word, as in PHP Laravel, where `$request->validated()` drops them. [The JSON lesson](L#30) rejected them with `RejectUnknownMembers`; here, that strictness is gone.',
          ],
        },
      ],
    },
    {
      title: 'Middleware',
      blocks: [
        {
          title: '7. A middleware with a key from .env',
          text: [
            'A middleware is a type with a `Handle(r, next)` method: call `next(r)` to go on, or return a response to stop. The key comes from the environment, read once in `services.New`:',
          ],
          path: 'services/services.go',
          app: true,
          files: { 'apikeys/apikeys.go': APIKEYS, 'routes/api.go': ROUTES_3, 'handlers/bookings/bookings.go': BOOKINGS_4 },
          code: SERVICES,
          after: [
            '`env.String(name, fallback)` reads `.env`, or the process’s environment on a server. The fallback is empty on purpose: `services.New` runs for every command, `key:generate` included, so it must not fail on a fresh clone. The code that **uses** the key reports it missing instead.',
          ],
        },
        {
          title: '8. The middleware, and a group',
          text: ['The middleware lives in a package named for what it does, and the routes that need it are registered through a group:'],
          path: 'apikeys/apikeys.go',
          app: true,
          files: { 'services/services.go': SERVICES, 'routes/api.go': ROUTES_3, 'handlers/bookings/bookings.go': BOOKINGS_4 },
          code: APIKEYS,
          run: { commands: [['route:list', '--path=api', '--middleware']], setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings/5522')] } },
          after: [
            '`route.Middleware(apikeys.Required{})` returns a router whose routes all run it; `route:list --middleware` shows it under each one. `m.API.Append(apikeys.Required{})` in `bootstrap/app.go` would put it on every API route instead.',
            'Here `NORDIC_API_KEY` is not set, so every request is a 500 whose message names the missing variable, and the log line has the file and line, the path and the request id. The response shows the message only because `APP_DEBUG=true` in `.env`.',
          ],
        },
        {
          title: '9. With the key, and in production',
          text: ['The same app with `NORDIC_API_KEY` in its environment: no key, a wrong key, the right key.'],
          path: 'apikeys/apikeys.go',
          app: true,
          hideCode: true,
          files: { 'services/services.go': SERVICES, 'routes/api.go': ROUTES_3, 'handlers/bookings/bookings.go': BOOKINGS_4 },
          code: APIKEYS,
          run: { env: { NORDIC_API_KEY: API_KEY }, setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings/5522'), curl('/api/bookings/5522', '-H', 'Authorization: Bearer wrong'), curl('/api/bookings/5522', ...bearer)] } },
          after: [
            'The comparison is `subtle.ConstantTimeCompare`, as in [the middleware lesson](L#32), so the time a wrong key takes does not tell an attacker how much of it was right. The 401’s body is the framework’s.',
          ],
        },
        {
          title: '10. APP_DEBUG=false',
          text: ['The missing key again, with `APP_DEBUG=false`, as on a production server:'],
          path: 'apikeys/apikeys.go',
          app: true,
          hideCode: true,
          files: { 'services/services.go': SERVICES, 'routes/api.go': ROUTES_3, 'handlers/bookings/bookings.go': BOOKINGS_4 },
          code: APIKEYS,
          run: { env: { APP_DEBUG: 'false' }, setup: SETUP, serve: { port: 8080, requests: [curl('/api/bookings/5522')] } },
          after: [
            'The client gets `Server Error` and nothing else; the cause stays in the log. This is the rule [the dependencies lesson](L#31) wrote by hand: a 500 logs the cause and tells the client nothing. Check `APP_DEBUG=false` before every deploy.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'app/Http/Requests/StoreBookingRequest.php',
        lang: 'php',
        lint: true,
        code: String.raw`<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreBookingRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'guest' => ['required', 'string', 'max:100'],
            'email' => ['required', 'email'],
            'check_in' => ['required', 'date'],
            'nights' => ['required', 'integer', 'min:1', 'max:30'],
        ];
    }
}`,
        after: [
          'The rules are the same words: `required`, `max:100`, `email`. The differences are in where they point. PHP names fields in strings, so `\'nigths\'` is a rule that never runs; Go points at `&f.Nights`, and a typo does not compile. PHP needs `integer` and `date` rules; in Go the field’s type is the rule. And `$request->validated()` is an array, while `r.Validate` gives you a typed `StoreBooking`, so the handler cannot read a field that was never validated.',
          'Middleware reads the same: `handle($request, Closure $next)` becomes `Handle(r, next)`. One difference: Laravel resolves middleware from the container by class name, and Laravel Go takes a value, `apikeys.Required{}`, which the compiler checks.',
        ],
      },
    ],
  },
  practice: {
    summary: 'The validation guide; PATCH with fields a request may leave out',
    text: [
      'Read `validation.md` in the app’s bundled docs ([the Laravel Go lesson](L#36) shows how to find them): the quickstart, the available rules, and “Fields a request may leave out”.',
    ],
    blocks: [
      {
        title: 'Exercise: change the nights',
        text: [
          'Add `Update` to the resource, for `PATCH /api/bookings/{booking}`. Its input is `type UpdateBooking struct { Nights validation.Sometimes[int] ´json:"nights"´ }` with `rule.Required, rule.Min(1), rule.Max(30)`. Answer 200 with the booking and its new nights, without changing `all` (it is shared by every request goroutine). Check that `{}` keeps the nights, `{"nights": 0}` is a 422, and `{"nights": null}` is a 422 too.'.replaceAll('´', '`'),
        ],
      },
    ],
  },
  next: 'Tomorrow: models and migrations, and the bookings move into Postgres.',
};
