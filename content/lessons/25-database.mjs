// Week 4 · Day 4 · Postgres with database/sql and the pgx driver.

const DEPS = ['github.com/jackc/pgx/v5 v5.13.0'];

// What `php artisan migrate` creates for the migration shown in section 0, plus a few rows.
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
create table payments (
    id bigserial primary key,
    booking_id bigint not null references bookings (id),
    provider_ref varchar(255) not null,
    amount_cents bigint not null,
    constraint payments_provider_ref_unique unique (provider_ref)
);
insert into bookings (guest, nights, total_cents, status, note) values
    ('Lina', 3, 45030, 'confirmed', null),
    ('Omar', 7, 105070, 'pending', 'Late check-in'),
    ('Sara', 2, 30020, 'pending', null);
insert into payments (booking_id, provider_ref, amount_cents) values (1, 'pi_3QX2', 45030);
`;

const OPEN = String.raw`// openDB opens the pool from DATABASE_URL and checks that the database answers.
func openDB(ctx context.Context) (*sql.DB, error) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return nil, errors.New("DATABASE_URL is not set")
	}
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(5)
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("connecting to the database: %w", err)
	}
	return db, nil
}`;

// Every program of this page starts the same way; main only adds what the section is about.
const program = (imports, body, extra = '', thirdParty = []) => String.raw`package main

import (
${imports.map(i => `\t"${i}"`).join('\n')}

${[...thirdParty.map(i => `\t"${i}"`), '\t_ "github.com/jackc/pgx/v5/stdlib"'].join('\n')}
)

${OPEN}
${extra}
func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	db, err := openDB(ctx)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer db.Close()

${body}
}`;

const db = { db: SCHEMA, deps: DEPS };

export default {
  description: 'Week 4, Day 4 of Go for PHP developers: Postgres with database/sql and the pgx driver on a Laravel schema: a connection pool, QueryRowContext and Scan, sql.ErrNoRows, rows loops, NULL columns, placeholders, Exec and RETURNING, and transactions that roll back.',
  practiceTime: '75 min',
  intro: [
    'A Go tool next to a Laravel app usually reads and writes the same database. There is no Eloquent: you write the SQL, and Go scans each row into variables or a struct. The standard library’s `database/sql` package is the interface; a **driver** for each database plugs into it. For Postgres that is **pgx**, the one third-party module of this lesson.',
    'Today: a pool, one row, many rows, NULL, placeholders, writes, and a transaction. Every program runs on the tables Laravel’s migration below creates.',
  ],
  sections: [
    {
      title: 'The tables',
      blocks: [
        {
          title: '0. The Laravel side',
          text: ['The migration Laravel owns. The Go programs never change the schema: migrations stay in Laravel, where the rest of the team expects them.'],
          path: 'database/migrations/2026_12_01_000000_create_bookings_tables.php',
          lang: 'php',
          lint: true,
          code: String.raw`<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bookings', function (Blueprint $table) {
            $table->id();
            $table->string('guest');
            $table->integer('nights');
            $table->bigInteger('total_cents');
            $table->string('status', 20)->default('pending');
            $table->string('note')->nullable();
            $table->timestamps();
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('booking_id')->constrained();
            $table->string('provider_ref')->unique();
            $table->bigInteger('amount_cents');
        });
    }
};`,
          after: ['`id()` is a `bigint`, so IDs are `int64` in Go. `integer` columns are `int32` in Postgres, and scan into an `int` fine. `nullable()` columns need care, as section 4 shows.'],
        },
      ],
    },
    {
      title: 'Connecting',
      blocks: [
        {
          title: '1. A pool, from DATABASE_URL',
          text: [
            '`go get github.com/jackc/pgx/v5` adds the driver to `go.mod`. The import `_ "github.com/jackc/pgx/v5/stdlib"` uses the blank identifier as the package name: nothing from the package is used by name, but importing it registers the driver as `"pgx"` with `database/sql`. That is the one common use of a blank import.',
            '`sql.Open` returns a `*sql.DB`, which is not one connection but a **pool** of them, safe to share between goroutines. `Open` itself does not connect; `PingContext` does, and fails fast with a clear message if the database is not there.',
          ],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	var version string
	if err := db.QueryRowContext(ctx, "select current_setting('server_version')").Scan(&version); err != nil {
		fmt.Fprintln(os.Stderr, "reading the version:", err)
		os.Exit(1)
	}
	fmt.Println("connected to Postgres", version)`),
          run: true,
          after: [
            'Run it with the same URL as Laravel’s `.env`: `DATABASE_URL=postgres://user:password@127.0.0.1:5432/nordic go run .`. Laravel splits it into `DB_HOST`, `DB_PORT` and friends; the URL form is what Go tools expect.',
            '`SetMaxOpenConns(5)` caps the pool. Postgres has a connection limit shared by Laravel’s workers too, so a Go tool should never open as many as it likes. Every call takes the `ctx` ([the context lesson](L#24)), so the 5-second budget covers connecting and every query.',
          ],
        },
      ],
    },
    {
      title: 'Reading',
      blocks: [
        {
          title: '2. One row, and sql.ErrNoRows',
          text: ['`QueryRowContext` runs a query that returns at most one row; `Scan` copies its columns, in order, into the variables you point to. No row at all is the error `sql.ErrNoRows`.'],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	for _, id := range []int64{2, 99} {
		guest, nights, err := bookingGuest(ctx, db, id)
		if errors.Is(err, sql.ErrNoRows) {
			fmt.Println("booking", id, "does not exist")
			continue
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println("booking", id, "is", guest, "for", nights, "nights")
	}`, String.raw`
func bookingGuest(ctx context.Context, db *sql.DB, id int64) (string, int, error) {
	var guest string
	var nights int
	err := db.QueryRowContext(ctx, "select guest, nights from bookings where id = $1", id).Scan(&guest, &nights)
	if err != nil {
		return "", 0, fmt.Errorf("reading booking %d: %w", id, err)
	}
	return guest, nights, nil
}
`),
          run: true,
          after: [
            '`$1` is a **placeholder**: the value `id` is sent separately from the SQL, so it can never change the query. Never build SQL with `fmt.Sprintf`: that is SQL injection, exactly as with string concatenation in PHP. Postgres numbers its placeholders `$1`, `$2`…; MySQL drivers use `?`.',
            'The error is wrapped with `%w`, so `errors.Is(err, sql.ErrNoRows)` still finds it in `main`. “Not found” is a normal answer here, not a failure: Laravel’s `find()` returns `null`, `findOrFail()` throws.',
          ],
        },
        {
          title: '3. Many rows, into structs',
          text: ['`QueryContext` returns `*sql.Rows`. Loop with `rows.Next()`, `Scan` each row, close the rows, and check `rows.Err()` after the loop, the same pattern as `bufio.Scanner` ([the logstat build day](L#06)).'],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	bookings, err := pendingBookings(ctx, db)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	for _, b := range bookings {
		fmt.Printf("%+v\n", b)
	}`, String.raw`
type Booking struct {
	ID         int64
	Guest      string
	Nights     int
	TotalCents int64
}

func pendingBookings(ctx context.Context, db *sql.DB) ([]Booking, error) {
	rows, err := db.QueryContext(ctx, "select id, guest, nights, total_cents from bookings where status = $1 order by id", "pending")
	if err != nil {
		return nil, fmt.Errorf("listing pending bookings: %w", err)
	}
	defer rows.Close()

	var bookings []Booking
	for rows.Next() {
		var b Booking
		if err := rows.Scan(&b.ID, &b.Guest, &b.Nights, &b.TotalCents); err != nil {
			return nil, fmt.Errorf("reading a pending booking: %w", err)
		}
		bookings = append(bookings, b)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("listing pending bookings: %w", err)
	}
	return bookings, nil
}
`),
          run: true,
          after: [
            '`defer rows.Close()` gives the connection back to the pool however the function returns. Forget it after an early `return`, and the pool slowly runs dry.',
            'The struct’s fields are scanned by position, matching the `select`. A column added to the query without a matching `&b.…` is an error at runtime, not compile time, so keep the two side by side.',
          ],
        },
        {
          title: '4. A NULL column',
          text: ['`note` is `nullable()`. Scanning a NULL into a `string` fails, because a `string` has no “no value”:'],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	var note string
	if err := db.QueryRowContext(ctx, "select note from bookings where id = $1", 1).Scan(&note); err != nil {
		fmt.Fprintln(os.Stderr, "reading the note:", err)
		os.Exit(1)
	}
	fmt.Println("note:", note)`),
          run: { exit: 1 },
        },
        {
          text: ['Scan into a pointer instead: NULL leaves it `nil`, a value points to it. It is the same idea as the optional JSON field in [the JSON lesson](L#15).'],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	for _, id := range []int64{1, 2} {
		var note *string
		if err := db.QueryRowContext(ctx, "select note from bookings where id = $1", id).Scan(&note); err != nil {
			fmt.Fprintln(os.Stderr, "reading the note:", err)
			os.Exit(1)
		}
		if note == nil {
			fmt.Println(id, "has no note")
			continue
		}
		fmt.Println(id, "note:", *note)
	}`),
          run: true,
          after: ['`database/sql` also has `sql.Null[string]`, a struct with `V` and `Valid` fields; it does the same job without a pointer. Pick one style per project. When a NULL should simply read as `""`, say so in SQL instead: `coalesce(note, \'\')`.'],
        },
      ],
    },
    {
      title: 'Writing',
      blocks: [
        {
          title: '5. Exec, RowsAffected and RETURNING',
          text: ['`ExecContext` runs a statement that returns no rows; its result tells you how many rows it changed. For an insert, `returning id` turns it into a query that returns the new ID.'],
          path: 'main.go',
          ...db,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	result, err := db.ExecContext(ctx, "update bookings set status = 'confirmed', updated_at = now() where id = $1 and status = 'pending'", 2)
	if err != nil {
		fmt.Fprintln(os.Stderr, "confirming booking 2:", err)
		os.Exit(1)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		fmt.Fprintln(os.Stderr, "confirming booking 2:", err)
		os.Exit(1)
	}
	fmt.Println("rows changed:", changed)

	var id int64
	err = db.QueryRowContext(ctx,
		"insert into bookings (guest, nights, total_cents, created_at, updated_at) values ($1, $2, $3, now(), now()) returning id",
		"Youssef", 14, 196140,
	).Scan(&id)
	if err != nil {
		fmt.Fprintln(os.Stderr, "creating the booking:", err)
		os.Exit(1)
	}
	fmt.Println("new booking:", id)`),
          run: true,
          after: [
            '`where … and status = \'pending\'` makes the update safe to run twice: the second time it changes 0 rows, and `RowsAffected` says so. Checking it is how a Go tool notices that someone else already processed a row.',
            'Laravel fills `created_at` and `updated_at` for you; plain SQL does not, so the queries set them with `now()`. A long query string can go on its own line inside the call’s parentheses, as here.',
          ],
        },
        {
          title: '6. A transaction',
          text: [
            '`db.BeginTx` starts a transaction and returns a `*sql.Tx` with the same query methods. `defer tx.Rollback()` right after it undoes everything if the function returns early; after a successful `Commit`, the deferred `Rollback` does nothing.',
            'Here the second payment reuses a provider reference that already exists, so the `unique` index rejects it, and the booking’s status change before it is rolled back too.',
          ],
          path: 'main.go',
          deps: ['github.com/jackc/pgx/v5 v5.13.0'],
          db: SCHEMA,
          code: program(['context', 'database/sql', 'errors', 'fmt', 'os', 'time'], String.raw`	err = recordPayment(ctx, db, 3, "pi_3QX2", 30020)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		fmt.Println("duplicate payment, nothing saved:", pgErr.ConstraintName)
	} else if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	var status string
	if err := db.QueryRowContext(ctx, "select status from bookings where id = 3").Scan(&status); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println("booking 3 is still", status)`, String.raw`
// recordPayment marks the booking paid and stores the payment, both or neither.
func recordPayment(ctx context.Context, db *sql.DB, bookingID int64, providerRef string, cents int64) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, "update bookings set status = 'paid', updated_at = now() where id = $1", bookingID); err != nil {
		return fmt.Errorf("marking booking %d paid: %w", bookingID, err)
	}
	if _, err := tx.ExecContext(ctx, "insert into payments (booking_id, provider_ref, amount_cents) values ($1, $2, $3)", bookingID, providerRef, cents); err != nil {
		return fmt.Errorf("storing payment %s: %w", providerRef, err)
	}
	return tx.Commit()
}
`, ['github.com/jackc/pgx/v5/pgconn']),
          run: true,
          after: [
            '`*pgconn.PgError` is pgx’s error type for an error Postgres reported; `23505` is Postgres’s code for a unique violation, the case Laravel shows as `UniqueConstraintViolationException`. `errors.As` finds it through the wrapping ([the error-wrapping lesson](L#10)).',
            'The deferred `Rollback`’s error is ignored on purpose: after a `Commit` it always returns `sql.ErrTxDone`, and after a failure the transaction is being abandoned anyway. It is `DB::transaction(function () { … })`, written out.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'RecordPayment.php',
        lang: 'php',
        code: String.raw`<?php
$booking = Booking::find(2);                        // null when missing: sql.ErrNoRows

DB::transaction(function () use ($booking, $ref, $cents) {
    $booking->update(['status' => 'paid']);
    $booking->payments()->create(['provider_ref' => $ref, 'amount_cents' => $cents]);
});`,
        after: [
          'Eloquent writes the SQL, maps columns to properties, fills timestamps and casts NULL to `null` for you. In Go each of those is a line you write: the query, the `Scan`, `now()`, a pointer for a nullable column. The gain is that every query the tool runs is in front of you, and none runs unless you wrote it.',
          'Libraries like sqlc (Go code generated from SQL files) and ORMs like GORM exist; for a tool next to a Laravel app, plain `database/sql` is usually all it needs, and Laravel keeps the migrations.',
        ],
      },
    ],
  },
  practice: {
    summary: 'The official database tutorial; one report',
    text: ['Read [Tutorial: Accessing a relational database](https://go.dev/doc/tutorial/database-access) on go.dev. It uses MySQL and `?` placeholders; everything else is the same as today.'],
    blocks: [
      {
        title: 'Exercise: revenue per status',
        text: ['Write `revenueByStatus(ctx, db) (map[string]int64, error)` that runs one `select status, sum(total_cents) … group by status` and returns the totals. Print them sorted by status ([the closures lesson](L#19) has the one-liner). Then add a booking with a NULL `total_cents` column by changing the schema in a scratch database: what does `sum` do with it, and what does your `Scan` need?'],
      },
    ],
  },
  next: 'Tomorrow: errgroup for many tasks that can fail, limits on how many run at once, and the race detector.',
};
