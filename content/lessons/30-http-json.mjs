// Week 5 · Day 2 · JSON request bodies, limits and validation with a Laravel-shaped 422.

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

const post = (body, ...extra) => ['-s', '-i', '-X', 'POST', '-H', 'Content-Type: application/json', ...extra, '-d', body, 'http://127.0.0.1:8080/api/bookings'];

const TYPES = go`// StoreBooking is the body of POST /api/bookings. Pointers tell a missing field from a zero one.
type StoreBooking struct {
	Guest  *string ´json:"guest"´
	Nights *int    ´json:"nights"´
	Email  string  ´json:"email"´
}`;

const WRITE_JSON = String.raw`// writeJSON sends v as a JSON response with the given status.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.MarshalWrite(w, v, json.Deterministic(true)); err != nil {
		slog.Error("writing the response", "err", err)
	}
}`;

const DECODE = String.raw`// maxBodyBytes is the largest request body accepted: a booking is a few hundred bytes.
const maxBodyBytes = 64 * 1024

// decodeJSON reads the request body into dst. On failure it has already answered the request, and
// returns false.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if mediaType := r.Header.Get("Content-Type"); !strings.HasPrefix(mediaType, "application/json") {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"message": "The request body must be JSON."})
		return false
	}
	body := http.MaxBytesReader(w, r.Body, maxBodyBytes)
	if err := json.UnmarshalRead(body, dst); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"message": "The request body is too large."})
			return false
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": "The request body is not valid JSON: " + err.Error()})
		return false
	}
	return true
}`;

const VALIDATE = String.raw`// validationErrors is Laravel's shape: each field with its messages.
type validationErrors map[string][]string

func (v validationErrors) add(field, message string) {
	v[field] = append(v[field], message)
}

// validate checks a StoreBooking the way a Form Request's rules() would.
func validate(req StoreBooking) validationErrors {
	errs := validationErrors{}
	switch {
	case req.Guest == nil || strings.TrimSpace(*req.Guest) == "":
		errs.add("guest", "The guest field is required.")
	case utf8.RuneCountInString(*req.Guest) > 255:
		errs.add("guest", "The guest field must not be greater than 255 characters.")
	}
	switch {
	case req.Nights == nil:
		errs.add("nights", "The nights field is required.")
	case *req.Nights < 1 || *req.Nights > 28:
		errs.add("nights", "The nights field must be between 1 and 28.")
	}
	if req.Email != "" {
		if _, err := mail.ParseAddress(req.Email); err != nil || !strings.Contains(req.Email, ".") {
			errs.add("email", "The email field must be a valid email address.")
		}
	}
	return errs
}

// writeValidation answers 422 the way Laravel does: the first message, and every field's messages.
func writeValidation(w http.ResponseWriter, errs validationErrors) {
	first := ""
	for _, field := range []string{"guest", "nights", "email"} {
		if messages, ok := errs[field]; ok {
			first = messages[0]
			break
		}
	}
	writeJSON(w, http.StatusUnprocessableEntity, map[string]any{"message": first, "errors": errs})
}`;

const MAIN = (handler, extraImports = []) => go`package main

import (
${['encoding/json/v2', 'errors', 'log/slog', 'net/http', 'os', 'strings', ...extraImports].sort().map(i => `\t"${i}"`).join('\n')}
)

${TYPES}

${WRITE_JSON}

${DECODE}
${handler}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/bookings", storeBooking)

	slog.Info("listening", "addr", ":8080")
	if err := http.ListenAndServe(":8080", mux); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}`;

const STORE_NO_VALIDATION = String.raw`
func storeBooking(w http.ResponseWriter, r *http.Request) {
	var req StoreBooking
	if !decodeJSON(w, r, &req) {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": req})
}`;

const STORE = String.raw`
${VALIDATE}

func storeBooking(w http.ResponseWriter, r *http.Request) {
	var req StoreBooking
	if !decodeJSON(w, r, &req) {
		return
	}
	if errs := validate(req); len(errs) > 0 {
		writeValidation(w, errs)
		return
	}

	const id = 5524 // stands in for the insert ... returning id of the Postgres lesson
	w.Header().Set("Location", "/api/bookings/5524")
	writeJSON(w, http.StatusCreated, map[string]any{"data": map[string]any{"id": id, "guest": strings.TrimSpace(*req.Guest), "nights": *req.Nights}})
}`;

export default {
  description: 'Week 5, Day 2 of Go for PHP developers: decode JSON request bodies with a size limit and a Content-Type check, answer 400, 413 and 415 correctly, and validate like a Form Request with a Laravel-shaped 422 response.',
  practiceTime: '60–75 min',
  intro: [
    'In Laravel a Form Request validates the body before the controller runs, and a failure becomes a 422 with `message` and `errors` without a line of yours. In Go the handler reads the body, decodes it, checks it and answers each failure itself.',
    'That is three kinds of failure, and they get different statuses: the body is not JSON at all (415 or 400), it is too large (413), or it is JSON with wrong values (422). Today builds a `POST /api/bookings` that answers all of them the way a Laravel client expects.',
  ],
  sections: [
    {
      title: 'Reading the body',
      blocks: [
        {
          title: '1. Decode, with a limit and a type check',
          text: [
            '`r.Body` is an `io.Reader` ([the JSON lesson](L#15) decoded readers). Two checks come first. The `Content-Type` header must say JSON, or the answer is **415 Unsupported Media Type**. And `http.MaxBytesReader` wraps the body so that reading more than `maxBodyBytes` fails: without it, one client can send a gigabyte and fill the server’s memory.',
            '`decodeJSON` answers the request itself when something is wrong and returns `false`, so each handler is two lines: decode or return.',
          ],
          path: 'main.go',
          code: MAIN(STORE_NO_VALIDATION),
          run: {
            serve: {
              port: 8080,
              requests: [
                post('{"guest": "Astrid", "nights": 3}'),
                post('{"guest": "Astrid", "nights": 3'),
                ['-s', '-i', '-X', 'POST', '-d', 'guest=Astrid', 'http://127.0.0.1:8080/api/bookings'],
                post('@big.json'),
              ],
            },
            files: { 'big.json': `{"guest": "${'A'.repeat(70000)}", "nights": 3}` },
          },
          after: [
            'Four requests: a good one, a JSON body cut off (400, with the decoder’s reason), a form-encoded body (415), and `big.json`, a body with a 70 KB guest name (413; `-d @file` makes curl send a file). `*http.MaxBytesError` is the error type the reader returns past the limit, found with `errors.As` ([the error-wrapping lesson](L#10)).',
            'The response echoes the decoded struct: `guest` and `nights` came out of their pointers, and `email`, not sent, is `""`. That is the place to validate.',
          ],
        },
      ],
    },
    {
      title: 'Validating',
      blocks: [
        {
          title: '2. Rules, and a 422 like Laravel’s',
          text: [
            '`validate` checks each field and collects messages in a `validationErrors`, a named map type with an `add` method ([the methods lesson](L#08)). The pointer fields tell “not sent” (`nil`) from “sent as 0”, so `nights: 0` gets the range message, not the required one. The messages are Laravel’s own wording, so the frontend shows the same text it already shows for PHP endpoints.',
            '`utf8.RuneCountInString` counts characters, not bytes: `len` of “Jørgen” is 7, its rune count is 6, and Laravel’s `max:255` counts characters. `mail.ParseAddress` checks an address the way mail software reads it.',
          ],
          path: 'main.go',
          code: MAIN(STORE, ['net/mail', 'unicode/utf8']),
          run: {
            serve: {
              port: 8080,
              requests: [
                post('{"guest": "Jørgen", "nights": 3, "email": "jorgen@example.com"}'),
                post('{"nights": 0, "email": "not-an-email"}'),
                post('{"guest": "  ", "email": "a@b"}'),
              ],
            },
          },
          after: [
            'The second request fails three rules, and the 422 lists every field with its message, `message` being the first one, exactly as Laravel’s handler builds it. v2 writes a map’s keys in no fixed order by default; `writeJSON` passes `json.Deterministic(true)`, which sorts them, so the same errors always give the same bytes, which tests and caches rely on.',
            '`201 Created` with a `Location` header is the HTTP answer to a POST that created something. `const id = 5524` stands in for the database insert of [the Postgres lesson](L#25); [the next lesson](L#31) connects the handler to a real pool.',
          ],
        },
        {
          title: '3. Why not a validation library',
          text: [
            'Libraries like `go-playground/validator` read rules from struct tags (`validate:"required,max=255"`), the closest thing to Laravel’s `rules()` array. They are widely used, and the messages they produce need translating into your API’s wording anyway.',
            'For a small service with a few endpoints, plain functions like `validate` are easier to read, test and change, and need no dependency. The rule of this course applies: a third-party module only where the standard library has no answer.',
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

final class StoreBookingRequest extends FormRequest
{
    /** @return array<string, list<string>> */
    public function rules(): array
    {
        return [
            'guest' => ['required', 'string', 'max:255'],
            'nights' => ['required', 'integer', 'between:1,28'],
            'email' => ['nullable', 'email'],
        ];
    }
}`,
        after: [
          'The three rules lines become about twenty lines of Go. In exchange, every check is a line you can read, step through and test without booting a framework, and each status code (400, 413, 415, 422) is a decision made in one place.',
          'Laravel also caps the body (`post_max_size` in `php.ini`) and refuses non-JSON for `$request->json()`; those limits are just outside your code. In Go they are part of the handler, and forgetting `MaxBytesReader` is the classic omission.',
        ],
      },
    ],
  },
  practice: {
    summary: 'Learn Go with Tests: JSON, routing and embedding; a test for validate',
    text: ['Do [JSON, routing and embedding](https://quii.gitbook.io/learn-go-with-tests/build-an-application/json) in Learn Go with Tests.'],
    blocks: [
      {
        title: 'Exercise: test the rules',
        text: ['Write a table test for `validate` ([the tests lesson](L#12)): each case is a `StoreBooking`, written with small helper functions `str(s string) *string` and `num(n int) *int` to make the pointers, and the expected `validationErrors`. Compare with `maps.EqualFunc` and `slices.Equal`. Cover every message, a valid booking with no email, and a 255-character name in Danish letters.'],
      },
    ],
  },
  next: 'Tomorrow: handlers as methods on a struct that holds the database pool, and one function that turns every error into the right status.',
};
