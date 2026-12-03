// The two or three rules each day leaves you with: shown at the end of the lesson, under "Remember".
// Rules, not a summary: what to do next time, in a sentence each.

export default {
  1: ['`go run .` to try, `go build` to ship; one module per folder, created with `go mod init`.', 'An unused import or variable is a compile error: delete it, do not silence it.'],
  2: ['A variable’s type never changes; convert on purpose with `float64(n)`, towards the type that keeps the information.', 'An unset variable is its zero value (`0`, `""`, `false`), never null.', 'Money is whole cents in an integer, never a `float64`.'],
  3: ['A function that can fail returns its error last; check it on the next line with `if err != nil`, then return.', 'On failure return the zero value and the error; on success the value and `nil`.', 'Never throw an error away with `_` without a reason you could say out loud.'],
  4: ['Always assign `append`’s result back: `ids = append(ids, id)`.', 'Use the comma-ok form when “missing” and “zero” mean different things.', 'Create maps with a literal or `make`, never a bare `var`, and sort keys before printing them.'],
  5: ['Turn arrays you pass around into structs: the compiler then knows every field.', '`range` gives copies; change slice elements through their index.', 'A fixed set of values is a named type with `iota` constants, and a `switch` with a `default` catches the rest.'],
  6: ['Stream big files with `bufio.Scanner`, set its line limit with `Buffer`, and always check `scanner.Err()`.', 'Put the work in a `run` function that returns an error; only `main` prints it and calls `os.Exit`, because `os.Exit` skips deferred calls.', '`defer` the close on the line right after the open succeeds.'],
  7: ['The compiler catches less than it seems: a quiet build does not mean a right answer. Check errors, assign appends, create maps, change through indexes.'],
  8: ['A function that must change its argument takes a pointer, and the `&` at the call shows it.', 'Methods that change their value have pointer receivers; keep all methods of a type on the same kind of receiver.', 'A function that changes a slice’s length returns the new slice.'],
  9: ['Define small interfaces where they are used; types satisfy them without saying so.', 'A method with a pointer receiver belongs to the pointer: store `&value` in the interface.', 'Write to an `io.Writer` instead of `os.Stdout`, and tests can read what you wrote.'],
  10: ['Pass errors up with `%w` and a few words about what you were doing; only `main` adds the final message.', '`errors.Is` for a known value, `errors.As` for a type with data; never compare messages.', 'Return `error`, never a concrete error type, so `nil` means nil.'],
  11: ['One folder is one package; a capital first letter exports a name, and that is the only visibility rule.', 'Unexported fields plus a `New…` function keep a type valid.', 'Name the module after its repository, and put everything not meant for others under `internal/`.'],
  12: ['Tests are `Test…` functions in `_test.go` files next to the code; `go test ./...` runs them all.', 'Write table tests with `t.Run`, and test the failure paths as carefully as the happy one.', 'Messages say what was called, what it returned, and what was wanted.'],
  13: ['`main` reads flags and picks exit codes (2 for wrong use, 1 for failed work); everything else lives in functions that take an `io.Reader` and an `io.Writer`.', 'Every line a real log broke your parser with becomes a test case.'],
  14: ['A test you have never seen fail proves nothing: break the code once and watch it fail.'],
};
