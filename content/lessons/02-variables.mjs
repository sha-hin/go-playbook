// Week 1 · Day 2 · Variables, types, zero values, constants, if and for.

export default {
  description: 'Day 2 of Go for PHP developers: var and :=, one fixed type per variable, zero values instead of null, conversions on purpose, constants, and the only loop Go has.',
  practiceTime: '45–60 min',
  intro: [
    'In PHP a variable holds anything, and its type can change from one line to the next. In Go a variable has one type, decided when it is created, for its whole life. The compiler checks every use against it.',
    'Today: the two ways to create a variable, the basic types, what a variable holds before you set it, how to convert between types, constants, and `if` and `for`.',
  ],
  sections: [
    {
      title: 'Creating variables',
      blocks: [
        {
          title: '1. var',
          text: ['The long form names the variable, then its type, then the value: `var name type = value`.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	var guest string = "Astrid"
	var nights int = 3

	fmt.Println(guest, "stays", nights, "nights")
}`,
          run: true,
          after: ['The type comes **after** the name. It reads left to right: “variable guest, a string, set to Astrid”. Every declaration in Go follows that order, function parameters too.'],
        },
        {
          title: '2. := declares and sets',
          text: ['Inside a function you usually write `:=` instead. Go takes the type from the value on the right.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	guest := "Astrid"
	nights := 3
	price := 129.50

	fmt.Printf("%s: %d nights at %.2f\n", guest, nights, price)
	fmt.Printf("types: %T, %T, %T\n", guest, nights, price)
}`,
          run: true,
          after: [
            '`%T` prints a value’s type, and `%.2f` prints a decimal number with two digits after the point. `3` became an `int` and `129.50` a `float64`, the default type for a whole number and for a decimal one.',
            '`:=` creates a **new** variable. To change an existing one, use plain `=`: `nights = 4`. `:=` works only inside functions; at the top of a file, outside any function, you must write `var`.',
          ],
        },
        {
          title: '3. A variable keeps its type',
          text: ['Once `nights` is an `int`, it holds whole numbers and nothing else:'],
          path: 'main.go',
          broken: true,
          expect: 'cannot use "four"',
          code: String.raw`package main

import "fmt"

func main() {
	nights := 3
	nights = "four"

	fmt.Println(nights)
}`,
          after: ['PHP would accept this and change the variable’s type to string. Go stops at the line: `\"four\"` is a string, and `nights` is an `int`. “Untyped string constant” is how the compiler names a string literal that has not been given a type yet.'],
        },
        {
          title: '4. Every variable must be used',
          text: ['Like the unused import in [the first lesson](L#01), a variable you create and never read is an error:'],
          path: 'main.go',
          broken: true,
          expect: 'declared and not used: total',
          code: String.raw`package main

import "fmt"

func main() {
	nights := 3
	total := nights * 129

	fmt.Println(nights, "nights")
}`,
          after: ['Most of the time it means a bug: you computed something and forgot to use it. Delete the line, or use the variable.'],
        },
      ],
    },
    {
      title: 'The basic types',
      blocks: [
        {
          table: [
            ['Type', 'Holds', 'Example'],
            ['`int`', 'A whole number, 64 bits on any modern machine', '`nights := 3`'],
            ['`float64`', 'A decimal number', '`rating := 4.5`'],
            ['`string`', 'Text, as UTF-8 bytes, and immutable', '`name := "Astrid"`'],
            ['`bool`', '`true` or `false`', '`paid := false`'],
            ['`int64`, `int32`, `uint8`…', 'Whole numbers of a fixed size, for files, protocols and databases', '`var id int64 = 42`'],
          ],
          after: [
            'Use `int` for counting and `float64` for measuring, unless a file format or a database column asks for an exact size. `byte` is another name for `uint8`, and you will see it whenever Go reads raw data.',
            'Money is never a `float64`: `0.1 + 0.2` is not exactly `0.3` in binary, in Go or in PHP. Keep money as whole cents in an `int64`, the way you would store it in a database column.',
          ],
        },
      ],
    },
    {
      title: 'Zero values',
      blocks: [
        {
          title: '5. A variable you never set is zero, not null',
          text: ['A `var` with no value gets its type’s **zero value**: `0` for numbers, `""` for strings, `false` for booleans.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	var nights int
	var rating float64
	var guest string
	var paid bool

	fmt.Printf("nights=%d rating=%v guest=%q paid=%t\n", nights, rating, guest, paid)
}`,
          run: true,
          after: [
            '`%q` prints a string in quotes, so an empty one is visible, and `%t` prints a boolean. There is no “undefined” and no “uninitialised” in Go: every variable always holds a valid value of its type.',
            'That replaces a lot of PHP’s `null` checks. A counter starts at `0`, a string you build starts as `""`, and code that adds to them just works. Where “no value” must be different from zero (a guest count that was never given is not zero guests), Go has other tools, covered when you need them.',
          ],
        },
      ],
    },
    {
      title: 'Converting between types',
      blocks: [
        {
          title: '6. No automatic conversion',
          text: ['PHP converts numbers silently. Go never does, not even from `int` to `float64`:'],
          path: 'main.go',
          broken: true,
          expect: 'mismatched types float64 and int',
          code: String.raw`package main

import "fmt"

func main() {
	total := 387.0
	nights := 3

	fmt.Println(total / nights)
}`,
          after: ['Both sides of `/` must have the same type. Go will not guess which one you meant, because each choice gives a different answer.'],
        },
        {
          title: '7. Convert on purpose',
          text: ['You convert with the type’s name, like a function call: `float64(nights)`.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	total := 387.0
	nights := 3
	guests := 2

	perNight := total / float64(nights)
	perGuest := nights / guests

	fmt.Printf("per night: %.2f\n", perNight)
	fmt.Println("nights per guest:", perGuest)
}`,
          run: true,
          after: [
            'Watch the second line: `3 / 2` between two `int`s is `1`, not `1.5`. Dividing whole numbers drops the remainder, like PHP’s `intdiv()`. `float64(3) / float64(2)` gives `1.5`.',
            'Converting a `float64` to an `int` drops the decimals: `int(2.9)` is `2`. Text to a number is different, because the text may not be a number at all; that comes with errors in the next lesson.',
          ],
        },
      ],
    },
    {
      title: 'Constants',
      blocks: [
        {
          title: '8. const',
          text: ['A value that never changes is a `const`. It is fixed at compile time; assigning to it later is an error.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

const maxGuests = 6
const cleaningFeeCents = 4500

func main() {
	nights := 3
	nightlyCents := 12950

	totalCents := nights*nightlyCents + cleaningFeeCents

	fmt.Println("max guests:", maxGuests)
	fmt.Println("total in cents:", totalCents)
}`,
          run: true,
          after: [
            'Constants can live at the top of the file, outside any function, like PHP’s `const` in a class. A constant written as a plain number has no fixed type until it is used, which is why `maxGuests` works with an `int` here and would work with a `float64` elsewhere.',
            'Names start lowercase here. In Go, a capital first letter means “visible outside this package”, like `public`. Week 2 covers it; until then, lowercase names.',
          ],
        },
      ],
    },
    {
      title: 'if and for',
      blocks: [
        {
          title: '9. if',
          text: ['No parentheses around the condition, and the braces are always required, even for one line.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	guests := 7
	maxGuests := 6

	if guests > maxGuests {
		fmt.Println("too many guests:", guests)
	} else if guests == maxGuests {
		fmt.Println("full house")
	} else {
		fmt.Println("room for", maxGuests-guests, "more")
	}
}`,
          run: true,
          after: ['The condition must be a `bool`. PHP’s `if ($count)` works because PHP treats `0` as false; in Go, `if guests` does not compile. Write the comparison: `if guests > 0`.'],
        },
        {
          title: '10. for is the only loop',
          text: ['Go has no `while` and no `do`. `for` does all of it, in three shapes.'],
          path: 'main.go',
          code: String.raw`package main

import "fmt"

func main() {
	// Like PHP's for: start; condition; step.
	for night := 1; night <= 3; night++ {
		fmt.Println("night", night)
	}

	// Only a condition: PHP's while.
	balance := 100
	for balance > 0 {
		balance -= 40
	}
	fmt.Println("balance:", balance)

	// No condition at all: forever, until break.
	attempt := 0
	for {
		attempt++
		if attempt == 3 {
			break
		}
	}
	fmt.Println("attempts:", attempt)
}`,
          run: true,
          after: [
            '`//` starts a comment, as in PHP. `night++` adds one; in Go it is a statement on its own line, never part of an expression like `$a = $i++`.',
            '`continue` skips to the next round and `break` leaves the loop, as in PHP. Looping over a list has its own form, `range`, in the slices lesson.',
          ],
        },
      ],
    },
  ],
  php: {
    blocks: [
      {
        path: 'booking.php',
        lang: 'php',
        code: String.raw`<?php
$nights = 3;
$nights = "four";          // fine: $nights is now a string
$total = 387.0 / $nights;  // a TypeError in PHP 8, at runtime

$guest;                    // undefined: null, and a warning when read
if ($count) { }            // 0, "" and [] are all false`,
        after: [
          'In Go every one of these lines is a compile error, found before the program ever runs. The honest cost: you write `float64(nights)` where PHP converted for you, and you think about types up front.',
          '`declare(strict_types=1)` and type declarations move PHP part of the way, but only for function parameters and properties, and only at runtime. A Go variable’s type is checked at every use, at compile time.',
        ],
      },
    ],
  },
  practice: {
    summary: 'A Tour of Go: variables to constants, for and if, one small program',
    text: [
      'In A Tour of Go, do the basics pages from [Variables](https://go.dev/tour/basics/8) to [Numeric Constants](https://go.dev/tour/basics/16), then the flow control pages from [For](https://go.dev/tour/flowcontrol/1) to [If and else](https://go.dev/tour/flowcontrol/7). Skip the exercise on page 8 for now; it uses functions, which come next.',
    ],
    blocks: [
      {
        title: 'Exercise: a price breakdown',
        text: [
          'A stay costs 12,950 cents a night for 4 nights, plus a 4,500-cent cleaning fee, split between 3 guests. Print the total, then each guest’s share in cents, then what is left over after splitting in whole cents (`%` gives the remainder). Use a `const` for the cleaning fee. Then print the share as a decimal amount of euros with two digits.',
        ],
      },
      {
        solution: true,
        path: 'main.go',
        code: String.raw`package main

import "fmt"

const cleaningFeeCents = 4500

func main() {
	nights := 4
	nightlyCents := 12950
	guests := 3

	totalCents := nights*nightlyCents + cleaningFeeCents
	shareCents := totalCents / guests
	leftoverCents := totalCents % guests

	fmt.Println("total:", totalCents)
	fmt.Println("each guest:", shareCents)
	fmt.Println("left over:", leftoverCents)
	fmt.Printf("each guest: %.2f EUR\n", float64(shareCents)/100)
}`,
        run: true,
      },
    ],
  },
  next: 'Tomorrow: functions that return two values, and errors that are ordinary values you check.',
};
