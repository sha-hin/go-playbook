// Week 2 · Day 4 · Packages and project layout.

const MAIN_TWO_FILES = String.raw`package main

import "fmt"

func main() {
	fmt.Println(formatEuros(38850))
	fmt.Println(formatEuros(4500))
}`;

const MONEY = String.raw`package main

import "fmt"

// formatEuros formats an amount in cents as euros: 38850 is "388.50 EUR".
func formatEuros(cents int) string {
	return fmt.Sprintf("%d.%02d EUR", cents/100, cents%100)
}`;

const PRICING = String.raw`// Package pricing computes what a stay costs.
package pricing

// cleaningFeeCents is added once to every stay.
const cleaningFeeCents = 4500

// TotalCents is the price of a stay: the nights, plus the cleaning fee.
func TotalCents(nights, nightlyCents int) int {
	return nights*nightlyCents + cleaningFeeCents
}`;

const MAIN_PRICING = String.raw`package main

import (
	"bookings/pricing"
	"fmt"
)

func main() {
	fmt.Println(pricing.TotalCents(3, 12950))
}`;

const PRICING_QUOTE = String.raw`// Package pricing computes what a stay costs.
package pricing

import "errors"

// cleaningFeeCents is added once to every stay.
const cleaningFeeCents = 4500

// TotalCents is the price of a stay: the nights, plus the cleaning fee.
func TotalCents(nights, nightlyCents int) int {
	return nights*nightlyCents + cleaningFeeCents
}

// Quote is a price offered to a guest. Its fields are unexported, so only NewQuote can make one,
// and every Quote has passed its checks.
type Quote struct {
	nights       int
	nightlyCents int
}

// NewQuote checks the stay and returns its quote.
func NewQuote(nights, nightlyCents int) (Quote, error) {
	if nights < 1 {
		return Quote{}, errors.New("a stay needs at least one night")
	}
	if nightlyCents < 0 {
		return Quote{}, errors.New("a price cannot be negative")
	}
	return Quote{nights: nights, nightlyCents: nightlyCents}, nil
}

// TotalCents is the quote's price, with the cleaning fee.
func (q Quote) TotalCents() int {
	return TotalCents(q.nights, q.nightlyCents)
}`;

export default {
  description: 'Week 2, Day 4 of Go for PHP developers: several files in one package, packages in folders, exported names with a capital letter, unexported fields with a constructor, module paths and internal/.',
  practiceTime: '45–60 min',
  intro: [
    'Until now every program was one file. Real Go code is split into **packages**: one folder is one package, and every `.go` file in that folder belongs to it. A package is Go’s namespace, and there is no other: no classes inside packages, no `namespace` line that can disagree with the folder.',
    'Today: several files in one package, a package of your own, the one rule for what is visible outside a package, and where the module name comes in.',
  ],
  sections: [
    {
      title: 'Files and packages',
      blocks: [
        {
          title: '1. Two files, one package',
          text: ['`go mod init bookings`, then two files in the same folder, both starting with `package main`. They share everything, as if they were one file.'],
          path: 'bookings/money.go',
          module: 'bookings',
          files: { 'main.go': MAIN_TWO_FILES },
          code: MONEY,
          after: ['`%02d` pads a number with zeros to two digits, so 5 cents prints as `05`.'],
        },
        {
          path: 'bookings/main.go',
          module: 'bookings',
          files: { 'money.go': MONEY },
          code: MAIN_TWO_FILES,
          run: true,
          after: ['`main.go` calls `formatEuros` with no import: same package, same folder. `go run .` compiles every file of the package. There is no `require` and no autoloader; the folder is the unit.'],
        },
        {
          title: '2. A package in a folder',
          text: ['A folder inside the module is another package. Its files start with the package’s name, which by convention is the folder’s name: `pricing/pricing.go` starts with `package pricing`.'],
          path: 'bookings/pricing/pricing.go',
          module: 'bookings',
          files: { 'main.go': MAIN_PRICING },
          code: PRICING,
        },
        {
          text: ['`main` imports it by its path: the module name from `go.mod`, then the folder. Then every use names the package: `pricing.TotalCents`.'],
          path: 'bookings/main.go',
          module: 'bookings',
          files: { 'pricing/pricing.go': PRICING },
          code: MAIN_PRICING,
          run: true,
          after: [
            'Standard library imports (`"fmt"`) have no dot in their first part; your own start with your module name. `gofmt` keeps imports sorted, which here puts `bookings/pricing` before `fmt`.',
            'The comment before `package pricing` is the package’s documentation, and the comments above each name are theirs. `go doc bookings/pricing` prints them, and pkg.go.dev shows them for published packages.',
          ],
        },
      ],
    },
    {
      title: 'Exported and unexported',
      blocks: [
        {
          title: '3. A capital letter exports a name',
          text: ['A name that starts with a capital letter is **exported**: visible to other packages. Anything else is visible only inside its own package. `TotalCents` is exported, `cleaningFeeCents` is not:'],
          path: 'bookings/main.go',
          module: 'bookings',
          files: { 'pricing/pricing.go': PRICING },
          broken: true,
          expect: 'undefined: pricing.cleaningFeeCents',
          code: String.raw`package main

import (
	"bookings/pricing"
	"fmt"
)

func main() {
	fmt.Println(pricing.TotalCents(3, 12950))
	fmt.Println(pricing.cleaningFeeCents)
}`,
          after: [
            'That is the whole visibility system: no `public`, `private` or `protected`, just the first letter. It applies to everything: functions, types, constants, variables, struct fields and methods. It is why `fmt.Println` is capitalised and why the struct fields in Week 1 were.',
          ],
        },
        {
          title: '4. Unexported fields and a constructor',
          text: ['An exported type can have unexported fields. Then code outside the package cannot set them, and the only way to get a valid value is the function the package offers. `NewQuote` is that function, by convention named `New` + the type.'],
          path: 'bookings/pricing/pricing.go',
          module: 'bookings',
          files: { 'main.go': String.raw`package main

import (
	"bookings/pricing"
	"fmt"
	"os"
)

func main() {
	quote, err := pricing.NewQuote(3, 12950)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(quote.TotalCents())
}` },
          code: PRICING_QUOTE,
        },
        {
          text: ['From outside, the fields do not exist:'],
          path: 'bookings/main.go',
          module: 'bookings',
          files: { 'pricing/pricing.go': PRICING_QUOTE },
          broken: true,
          expect: 'nights',
          code: String.raw`package main

import (
	"bookings/pricing"
	"fmt"
)

func main() {
	quote := pricing.Quote{nights: 0, nightlyCents: 12950}

	fmt.Println(quote.TotalCents())
}`,
          after: [
            'A `Quote` with zero nights can no longer be made outside `pricing`. `pricing.Quote{}` still compiles, an empty quote, and its zero value should be harmless: here it costs only the cleaning fee. Where even that is wrong, return a pointer from `NewQuote` and document that callers must use it.',
            'It is PHP’s private properties with a constructor that validates, without the class keyword.',
          ],
        },
      ],
    },
    {
      title: 'Modules and layout',
      blocks: [
        {
          title: '5. The module path',
          text: ['A module you publish is named after where it lives, so that `go get` can download it:'],
          path: 'terminal',
          lang: 'shell',
          fragment: true,
          code: String.raw`go mod init github.com/you/bookings`,
          after: [
            'Then imports read `"github.com/you/bookings/pricing"`. The path is only a name until it is published; nothing is downloaded for your own packages. Use the full path for anything that will be a repository, as every tool in this course will be from logstat v2 on.',
          ],
        },
        {
          title: '6. A typical layout, and internal/',
          path: 'logstat/',
          lang: 'tree',
          fragment: true,
          code: String.raw`logstat/
├── go.mod                 (module github.com/you/logstat)
├── main.go                (package main: flags, output, exit codes)
└── internal/
    └── logparse/
        ├── logparse.go    (package logparse: reading entries)
        └── logparse_test.go`,
          after: [
            'A package inside a folder named `internal` can be imported only by code in the folder that contains `internal`, here only by `logstat` itself. Another module that imports `github.com/you/logstat/internal/logparse` gets a compile error. Use `internal/` for every package that is not meant for other people: you can then change it freely.',
            'Keep the layout flat. A small tool is `main.go` plus one or two packages; there is no `src/`, and no folder per class. Two packages cannot import each other: an import cycle is a compile error, which keeps the dependencies a tree.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        table: [
          ['PHP / Laravel', 'Go'],
          ['`namespace App\\Pricing;` + PSR-4 autoloading', 'the folder `pricing/` and `package pricing`'],
          ['`use App\\Pricing\\Calculator;`', '`import "github.com/you/bookings/pricing"`, then `pricing.Name`'],
          ['`public` / `private` / `protected`', 'a capital or a lowercase first letter; nothing in between'],
          ['A class per file', 'any number of types and functions per file; the package is the unit'],
          ['`@internal` in a docblock', '`internal/`, enforced by the compiler'],
          ['`composer.json` `name`', '`go.mod` `module`'],
        ],
        after: ['The honest difference: there is no `protected`, because there is no inheritance. Code that would extend a base class in Laravel uses a small interface ([the interfaces lesson](L#09)) or a struct inside another struct in Go.'],
      },
    ],
  },
  practice: {
    summary: 'How to Write Go Code, and a package of your own',
    text: [
      'Read [How to Write Go Code](https://go.dev/doc/code), the Go team’s short official guide to modules, packages and `go install`. Skip its “Testing” section for now; tests come next.',
    ],
    blocks: [
      {
        title: 'Exercise: move the levels into a package',
        text: [
          'In a module `levels`, create `internal/level/level.go` with `package level`, the `Level` type, its constants and its `String` method from [the interfaces lesson](L#09), plus a `Parse(name string) (Level, error)` function. In `main.go`, parse `"WARNING"` and `"LOUD"` and print the results. Decide which names must be exported and which must not.',
        ],
      },
      {
        solution: true,
        path: 'levels/internal/level/level.go',
        module: 'levels',
        files: { 'main.go': String.raw`package main

import (
	"fmt"
	"levels/internal/level"
)

func main() {
	for _, name := range []string{"WARNING", "LOUD"} {
		l, err := level.Parse(name)
		if err != nil {
			fmt.Println("error:", err)
			continue
		}
		fmt.Println("parsed:", l, int(l))
	}
}` },
        code: String.raw`// Package level is the severity of a log entry.
package level

import "fmt"

// Level is a log entry's severity, from Debug to Error.
type Level int

// The levels, in order of severity.
const (
	Debug Level = iota
	Info
	Warning
	Error
)

var names = []string{"DEBUG", "INFO", "WARNING", "ERROR"}

func (l Level) String() string {
	if l < 0 || int(l) >= len(names) {
		return fmt.Sprintf("Level(%d)", int(l))
	}
	return names[l]
}

// Parse returns the level with the given name, as Laravel writes it.
func Parse(name string) (Level, error) {
	for i, known := range names {
		if name == known {
			return Level(i), nil
		}
	}
	return Debug, fmt.Errorf("unknown level %q", name)
}`,
        run: true,
        after: ['The type, its constants and `Parse` are exported because `main` uses them. `names` is not: callers get names through `String`, and nobody outside can change the slice. Inside the package the type is `Level`; outside it reads `level.Level`, so the package name and the type name should not repeat each other more than that.'],
      },
    ],
  },
  next: 'Tomorrow: tests, which in Go are ordinary functions in files that end in _test.go.',
};
