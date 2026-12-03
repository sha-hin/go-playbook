// Week 1 · Day 5 · Structs, slices of structs, named types with iota constants, switch.

export default {
  description: 'Day 5 of Go for PHP developers: structs instead of associative arrays, a slice of structs, named types with iota constants for a fixed set of values, and switch without break.',
  practiceTime: '45–60 min',
  intro: [
    'In PHP, a booking is often an associative array: `[\'guest\' => \'Astrid\', \'nights\' => 3]`, where any key may be missing or misspelled. In Go it is a **struct**: a type you define, with named fields of fixed types, checked by the compiler.',
    'Today: structs, slices of structs and the copy trap of `range`, a named type with constants for a fixed set of values like log levels, and `switch`.',
  ],
  sections: [
    {
      title: 'Structs',
      blocks: [
        {
          title: '1. Define a type, make a value',
          text: ['`type Booking struct { … }` defines a new type with three fields. A **struct literal** creates a value of it, naming each field.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Booking struct {
	Guest  string
	Nights int
	Paid   bool
}

func main() {
	b := Booking{Guest: "Astrid", Nights: 3, Paid: true}

	fmt.Println(b.Guest, "stays", b.Nights, "nights")
	fmt.Printf("%v\n", b)
	fmt.Printf("%+v\n", b)
}`,
          run: true,
          after: [
            'Fields are read and written with a dot: `b.Nights = 4`. `%v` prints the values; `%+v` adds the field names, which is what you want in a log line or while debugging.',
            'Like a class with public typed properties and no methods yet. Methods come in Week 2. The field names start with a capital letter, which will matter once code is split into packages; for a type you share, that is the usual style.',
          ],
        },
        {
          title: '2. Fields you leave out are zero',
          text: ['A struct literal does not have to name every field. The ones you leave out get their zero value, and so does every field of a struct declared with `var`.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Booking struct {
	Guest  string
	Nights int
	Paid   bool
}

func main() {
	draft := Booking{Guest: "Bjorn"}
	var empty Booking

	fmt.Printf("%+v\n", draft)
	fmt.Printf("%+v\n", empty)
}`,
          run: true,
          after: ['There is no constructor that must run. When a struct needs rules (nights must be at least 1), write a function that checks them and returns the struct and an error, the shape from [the errors lesson](L#03): `func newBooking(guest string, nights int) (Booking, error)`.'],
        },
        {
          title: '3. A field that does not exist',
          text: ['A misspelled key in a PHP array is a new key, silently. A misspelled field in Go does not compile:'],
          path: 'main.go',
          broken: true,
          expect: 'unknown field Night in struct literal',
          code: String.raw`package main

import "fmt"

type Booking struct {
	Guest  string
	Nights int
}

func main() {
	b := Booking{Guest: "Astrid", Night: 3}

	fmt.Println(b)
}`,
          after: ['The compiler knows every field of every struct. That is the main reason to turn the arrays you pass around into structs.'],
        },
      ],
    },
    {
      title: 'A slice of structs',
      blocks: [
        {
          title: '4. Loop over records',
          text: ['`[]Booking` is a slice of bookings: the Go version of a list of rows.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Booking struct {
	Guest  string
	Nights int
}

func main() {
	bookings := []Booking{
		{Guest: "Astrid", Nights: 3},
		{Guest: "Bjorn", Nights: 7},
		{Guest: "Clara", Nights: 2},
	}

	total := 0
	for _, b := range bookings {
		total += b.Nights
	}

	fmt.Println(len(bookings), "bookings,", total, "nights")
}`,
          run: true,
          after: ['Inside the braces of a `[]Booking`, each element can leave out the type name: `{Guest: "Astrid", Nights: 3}` instead of `Booking{…}`.'],
        },
        {
          title: '5. range copies each struct',
          text: ['The copy from [the slices lesson](L#04) matters here. Changing `b` changes the copy, and the slice stays the same:'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Booking struct {
	Guest  string
	Nights int
}

func main() {
	bookings := []Booking{{Guest: "Astrid", Nights: 3}, {Guest: "Bjorn", Nights: 7}}

	for _, b := range bookings {
		b.Nights++
	}
	fmt.Println("after the copy loop: ", bookings)

	for i := range bookings {
		bookings[i].Nights++
	}
	fmt.Println("after the index loop:", bookings)
}`,
          run: true,
          after: [
            'Nothing warns you about the first loop: it compiles, `go vet` and `staticcheck` are quiet, and the program prints the old numbers. To change elements, loop over the indexes with `for i := range bookings` and write through `bookings[i]`.',
            'This is the opposite of PHP, where `foreach ($bookings as &$b)` needs the `&` to change the original, and plain `foreach` over an array of objects changes the objects. In Go, a struct in a slice is a value, not a reference to an object.',
          ],
        },
      ],
    },
    {
      title: 'A fixed set of values',
      blocks: [
        {
          title: '6. A named type with constants',
          text: ['Go has no `enum` keyword. You make a new type from `int`, then a block of constants of that type. `iota` counts up from 0 inside the block.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Level int

const (
	Debug Level = iota
	Info
	Warning
	Error
)

func main() {
	var current Level = Warning

	fmt.Println(Debug, Info, Warning, Error)
	fmt.Println("current:", current, "is serious:", current >= Warning)
}`,
          run: true,
          after: [
            'In a `const ( … )` block, a line with only a name repeats the line above it, with `iota` one higher: `Info` is `Level(1)`, `Warning` is `Level(2)`. The order is the severity, so `>=` compares levels.',
            '`Level` is a new type, not an `int`: passing a plain `int` where a `Level` is expected needs a conversion, so the signature `func log(level Level, …)` documents itself. It prints as a number for now; Week 2 gives it a name with a method.',
          ],
        },
      ],
    },
    {
      title: 'switch',
      blocks: [
        {
          title: '7. switch with no break',
          text: ['A `switch` runs the first matching `case` and stops. There is no `break` to forget, and one case can list several values.'],
          path: 'main.go',
          code: String.raw`package main

import (
	"errors"
	"fmt"
)

type Level int

const (
	Debug Level = iota
	Info
	Warning
	Error
)

func parseLevel(text string) (Level, error) {
	switch text {
	case "DEBUG":
		return Debug, nil
	case "INFO", "NOTICE":
		return Info, nil
	case "WARNING":
		return Warning, nil
	case "ERROR", "CRITICAL", "ALERT", "EMERGENCY":
		return Error, nil
	default:
		return Debug, errors.New("unknown level " + text)
	}
}

func main() {
	level, err := parseLevel("CRITICAL")
	fmt.Println(level, err)

	level, err = parseLevel("LOUD")
	fmt.Println(level, err)
}`,
          run: true,
          after: [
            'Laravel’s logger writes eight levels, from `DEBUG` to `EMERGENCY`; this program folds them into four. `default` is the case for everything else. On an error the function still has to return a `Level`; it returns the zero one, `Debug`, and the caller must not use it.',
            'PHP’s `match` is the closer relative: no fall-through, several values per arm. Go’s `switch` can also run statements in a case, not only return a value.',
          ],
        },
        {
          title: '8. switch with no value',
          text: ['Leave out the value and each `case` is a condition. It is a cleaner chain of `if … else if`.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func discountPercent(nights int) int {
	switch {
	case nights >= 28:
		return 30
	case nights >= 7:
		return 10
	default:
		return 0
	}
}

func main() {
	fmt.Println(discountPercent(3), discountPercent(7), discountPercent(30))
}`,
          run: true,
          after: ['The cases are checked top to bottom, so the order is part of the logic: put the most specific condition first, as here.'],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'Booking.php',
        lang: 'php',
        code: String.raw`<?php
enum Level: int
{
    case Debug = 0;
    case Info = 1;
    case Warning = 2;
    case Error = 3;
}

final class Booking
{
    public function __construct(
        public string $guest,
        public int $nights,
        public bool $paid = false,
    ) {}
}

$level = match ($text) {
    'INFO', 'NOTICE' => Level::Info,
    default => throw new ValueError("unknown level $text"),
};`,
        after: [
          'A struct is close to a PHP class with constructor-promoted public properties. The difference is the copy: assigning a struct, passing it to a function or taking it out of a slice copies all its fields, while a PHP object is always shared.',
          'PHP 8.1’s enums are stricter than Go’s constants: `Level::from(9)` throws, while in Go `Level(9)` is a valid `Level` that matches none of the constants. A `switch` with a `default` case, as in `parseLevel`, is where Go code catches that.',
        ],
      },
    ],
  },
  practice: {
    summary: 'A Tour of Go: structs and switch, one small program',
    text: [
      'In A Tour of Go, do [Structs](https://go.dev/tour/moretypes/2), [Struct Fields](https://go.dev/tour/moretypes/3) and [Struct Literals](https://go.dev/tour/moretypes/5); the pointer pages next to them are Week 2. Then the flow control pages [Switch](https://go.dev/tour/flowcontrol/9) to [Switch with no condition](https://go.dev/tour/flowcontrol/11). [Defer](https://go.dev/tour/flowcontrol/12) and [Stacking defers](https://go.dev/tour/flowcontrol/13) prepare the build day.',
    ],
    blocks: [
      {
        title: 'Exercise: a status report',
        text: [
          'Define `type Status int` with the constants `Pending`, `Confirmed` and `Cancelled`, and a `Booking` struct with `Guest string`, `Nights int` and `Status Status`. Make a slice of five bookings. Cancel every booking of more than 10 nights (change the slice, not a copy), then print the number of bookings per status, using a `switch` to turn each status into a label.',
        ],
      },
      {
        solution: true,
        path: 'main.go',
        code: String.raw`package main

import "fmt"

type Status int

const (
	Pending Status = iota
	Confirmed
	Cancelled
)

type Booking struct {
	Guest  string
	Nights int
	Status Status
}

func label(s Status) string {
	switch s {
	case Pending:
		return "pending"
	case Confirmed:
		return "confirmed"
	case Cancelled:
		return "cancelled"
	default:
		return "unknown"
	}
}

func main() {
	bookings := []Booking{
		{Guest: "Astrid", Nights: 3, Status: Confirmed},
		{Guest: "Bjorn", Nights: 14, Status: Confirmed},
		{Guest: "Clara", Nights: 2},
		{Guest: "Dagny", Nights: 21},
		{Guest: "Erik", Nights: 5, Status: Confirmed},
	}

	for i := range bookings {
		if bookings[i].Nights > 10 {
			bookings[i].Status = Cancelled
		}
	}

	counts := map[Status]int{}
	for _, b := range bookings {
		counts[b.Status]++
	}
	for _, s := range []Status{Pending, Confirmed, Cancelled} {
		fmt.Printf("%-9s %d\n", label(s), counts[s])
	}
}`,
        run: true,
        after: ['The map’s key is a `Status`, and the report loops over a fixed slice of statuses instead of the map, so the order never changes. Clara and Dagny have no `Status` in the literal, so they are `Pending`, the zero value.'],
      },
    ],
  },
  next: 'Tomorrow is the build day: everything from this week in one tool that reads a real laravel.log.',
};
