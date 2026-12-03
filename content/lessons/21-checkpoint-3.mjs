// Week 3 · Day 7 · Checkpoint: five broken programs from this week, plus csv2json's exit check.

const go = (s, ...v) => String.raw(s, ...v).replaceAll('´', '`');

export default {
  description: 'Week 3 checkpoint for Go beginners coming from PHP: fix five broken programs (an unexported JSON field, a CSV writer never flushed, a JSON name with the wrong case, a generic function without a constraint, a closure that sees a later change) and pass csv2json’s exit check with flat memory on 1M rows.',
  practiceTime: '1–2 h',
  intro: [
    'Five broken programs from this week. One does not compile. The other four run without an error and give a wrong or an empty answer, which is what data bugs look like in production: nothing crashes, and the numbers are wrong.',
    'For each: run it, say in one sentence what went wrong, then fix it. Then put csv2json through its exit check, including the memory test on a million rows.',
  ],
  sections: [
    {
      title: '1. The score that never reaches the API',
      blocks: [
        {
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"fmt"
	"os"
)

type Answer struct {
	Question string ´json:"question"´
	score    int
}

func main() {
	data, err := json.Marshal(Answer{Question: "q1", score: 5})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(string(data))
}`,
          run: true,
        },
        {
          solution: true,
          text: [
            '**One sentence:** `score` starts with a lowercase letter, so it is unexported and the `json` package cannot see it; it was dropped without an error.',
            '**The fix:** export it and name it in a tag ([the JSON lesson](L#15)). A test that compares the exact JSON output, as csv2json’s does, catches this the first time it runs.',
          ],
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"fmt"
	"os"
)

type Answer struct {
	Question string ´json:"question"´
	Score    int    ´json:"score"´
}

func main() {
	data, err := json.Marshal(Answer{Question: "q1", Score: 5})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println(string(data))
}`,
          run: true,
        },
      ],
    },
    {
      title: '2. The export that is always empty',
      blocks: [
        {
          path: 'main.go',
          code: String.raw`package main

import (
	"encoding/csv"
	"fmt"
	"os"
)

func main() {
	writer := csv.NewWriter(os.Stdout)

	for _, row := range [][]string{{"evaluation_id", "average"}, {"9001", "4.50"}} {
		if err := writer.Write(row); err != nil {
			fmt.Fprintln(os.Stderr, "writing a row:", err)
			os.Exit(1)
		}
	}
}`,
          run: true,
          after: ['The output is empty, and the exit code is 0.'],
        },
        {
          solution: true,
          text: [
            '**One sentence:** `csv.Writer` buffers rows in memory, and nothing flushed the buffer before the program ended, so the rows were never written.',
            '**The fix:** `Flush`, then check `Error` ([the CSV lesson](L#16)). The same goes for every `bufio.Writer`.',
          ],
          path: 'main.go',
          code: String.raw`package main

import (
	"encoding/csv"
	"fmt"
	"os"
)

func main() {
	writer := csv.NewWriter(os.Stdout)

	for _, row := range [][]string{{"evaluation_id", "average"}, {"9001", "4.50"}} {
		if err := writer.Write(row); err != nil {
			fmt.Fprintln(os.Stderr, "writing a row:", err)
			os.Exit(1)
		}
	}

	writer.Flush()
	if err := writer.Error(); err != nil {
		fmt.Fprintln(os.Stderr, "writing the CSV:", err)
		os.Exit(1)
	}
}`,
          run: true,
        },
      ],
    },
    {
      title: '3. A webhook that books zero nights',
      blocks: [
        {
          text: ['The channel manager sends `{"booking_id": 1042, "nights": 3}`:'],
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"fmt"
	"os"
)

type Webhook struct {
	BookingID int ´json:"booking_id"´
	Nights    int ´json:"Nights"´
}

func main() {
	var hook Webhook
	if err := json.Unmarshal([]byte(´{"booking_id": 1042, "nights": 3}´), &hook); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("booking %d: %d nights\n", hook.BookingID, hook.Nights)
}`,
          run: true,
        },
        {
          solution: true,
          text: [
            '**One sentence:** v2 matches member names exactly, so the tag `Nights` does not match `nights`; the member was ignored and the field kept its zero value.',
            '**The fix:** the tag must match the JSON ([the JSON lesson](L#15)). For an API you control, also reject unknown members: then this mistake is an error, not a silent 0.',
          ],
          path: 'main.go',
          code: go`package main

import (
	"encoding/json/v2"
	"fmt"
	"os"
)

type Webhook struct {
	BookingID int ´json:"booking_id"´
	Nights    int ´json:"nights"´
}

func main() {
	var hook Webhook
	if err := json.Unmarshal([]byte(´{"booking_id": 1042, "nights": 3}´), &hook); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("booking %d: %d nights\n", hook.BookingID, hook.Nights)
}`,
          run: true,
        },
      ],
    },
    {
      title: '4. A sum for any type',
      blocks: [
        {
          path: 'main.go',
          broken: true,
          expect: 'operator + not defined',
          code: String.raw`package main

import "fmt"

func Sum[T any](values []T) T {
	var total T
	for _, v := range values {
		total += v
	}
	return total
}

func main() {
	fmt.Println(Sum([]int{3, 7, 2}))
}`,
        },
        {
          solution: true,
          text: [
            '**One sentence:** `any` allows every type, including ones that cannot be added, so the compiler refuses `+` inside the function even though the call uses `int`.',
            '**The fix:** a constraint that lists types with `+` ([the generics lesson](L#18)). `cmp.Ordered` would work too, because strings can be added; a `Number` constraint says what is meant.',
          ],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

type Number interface {
	~int | ~int64 | ~float64
}

func Sum[T Number](values []T) T {
	var total T
	for _, v := range values {
		total += v
	}
	return total
}

func main() {
	fmt.Println(Sum([]int{3, 7, 2}))
}`,
          run: true,
        },
      ],
    },
    {
      title: '5. A filter that changed its mind',
      blocks: [
        {
          text: ['The report keeps answers scoring 3 or more, then a second report wants 5 only:'],
          path: 'main.go',
          code: String.raw`package main

import (
	"fmt"
	"slices"
)

func main() {
	scores := []int{5, 4, 3, 2}

	minimum := 3
	passes := func(score int) bool { return score >= minimum }

	minimum = 5
	excellent := func(score int) bool { return score >= minimum }

	fmt.Println("passing:  ", slices.DeleteFunc(slices.Clone(scores), func(s int) bool { return !passes(s) }))
	fmt.Println("excellent:", slices.DeleteFunc(slices.Clone(scores), func(s int) bool { return !excellent(s) }))
}`,
          run: true,
          after: ['`slices.DeleteFunc` removes the elements for which the function returns `true`, in place, so each report works on its own `slices.Clone` of the scores.'],
        },
        {
          solution: true,
          text: [
            '**One sentence:** both closures share the one variable `minimum`, so changing it to 5 changed the first filter too; “passing” lost the 4 and the 3.',
            '**The fix:** give each filter its own copy of the value, by making the filters with a function that takes it as a parameter ([the closures lesson](L#19)).',
          ],
          path: 'main.go',
          code: String.raw`package main

import (
	"fmt"
	"slices"
)

// atLeast returns a filter that keeps scores of at least minimum. Each call has its own minimum.
func atLeast(minimum int) func(int) bool {
	return func(score int) bool { return score >= minimum }
}

func main() {
	scores := []int{5, 4, 3, 2}

	passes := atLeast(3)
	excellent := atLeast(5)

	fmt.Println("passing:  ", slices.DeleteFunc(slices.Clone(scores), func(s int) bool { return !passes(s) }))
	fmt.Println("excellent:", slices.DeleteFunc(slices.Clone(scores), func(s int) bool { return !excellent(s) }))
}`,
          run: true,
        },
      ],
    },
    {
      title: 'The csv2json exit check',
      text: ['Before Week 4, your csv2json from [the build day](L#20) must pass every line of this table.'],
      blocks: [
        {
          table: [
            ['Check', 'How'],
            ['Memory stays flat on a 1M-row file', 'Generate 1M rows with `generate.php`, then compare the peak memory of a 100K and a 1M run: on Linux `/usr/bin/time -v ./csv2json …` (“Maximum resident set size”), on macOS `/usr/bin/time -l`. They should be within a few MB.'],
            ['Bad rows never stop the run', 'Every rejected row is in the errors file with its line and reason, and the JSON has the rest.'],
            ['Too many bad rows is a failure', 'A file of only bad rows exits with 1.'],
            ['An Excel export works', 'Save a sample from Excel as “CSV UTF-8” and run it.'],
            ['Identical to the PHP version', '`cmp` on both outputs and both error files prints nothing.'],
            ['Every writer is flushed and every written file closed with its error checked', 'Read `convert.go` and `run`.'],
            ['`gofmt -l .`, `go vet ./...` and `staticcheck ./...` print nothing; `go test ./...` passes', 'Run all four.'],
          ],
        },
      ],
    },
  ],
  php: {
    title: 'What PHP would have done',
    text: ['The same five mistakes in PHP:'],
    blocks: [
      {
        table: [
          ['Mistake', 'PHP', 'Go'],
          ['1. A private field', '`json_encode` skips private properties too: the same bug', 'Unexported fields are skipped'],
          ['2. A buffer never flushed', '`fputcsv` writes through PHP’s stream buffer, flushed at exit', 'Nothing written without `Flush`'],
          ['3. A key with the wrong case', '`$data[\'Nights\']` is `null`, `(int) null` is `0`: the same bug', 'Exact matching: the field stays 0'],
          ['4. Adding values of any type', '`$total += $v` works, or throws a `TypeError` at runtime', 'A compile error until the constraint allows `+`'],
          ['5. A closure seeing a later change', '`use ($minimum)` copies: no bug; `use (&$minimum)` shares: the same bug', 'Closures always share'],
        ],
      },
    ],
  },
  next: 'Week 4 starts with goroutines: running work at the same time, and waiting for all of it.',
};
