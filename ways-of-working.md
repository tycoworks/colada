# Ways of working

How Colada gets built, with agents writing most of the code. The maintainer reads one page before the code and the finished branch after it. In between, an agent acting as the architect runs the work, and other agents build, test, and review.

This is a first version, to try on the new gateway.

## 1. Agree the page

The architect writes a page, and nobody writes code until the maintainer agrees to it. The page has:

- **What needs this now.** It names the app, or the next piece of work, that uses it. If nothing does, it waits.
- **What it sits on.** It lists each layer and library below, and says whether each one is settled. If one isn't, that's the next piece of work.
- **The case against building it now.** The architect looks up the facts and makes this case before the maintainer reads the page.
- **The layers.** Each gets one sentence, and a list of what it can import.
- **The main functions, as pseudocode.** Each layer has one, in about ten lines.
- **The rules it has to keep, with one worked example.** The example shows what happens, what Colada sends, and what the client has afterwards.

If the branch would be too long to read in one sitting, the architect splits it.

If nobody knows what the layer below has to offer, an agent finds out by building a rough version in a throwaway copy. That version never merges.

## 2. Build it

- The agent gets the page and the [constitution](constitution.md).
- If the new code doesn't fit what's there, the first commit makes room for it and changes nothing else.
- The agent writes the rule test before the code. The test makes up events at random, and checks the page's rules after each one.
- The agent adds the code in small steps. After each step, the whole path still runs.
- The agent commits on the branch as it goes, without asking.
- **The agent stops if a step has to change the layer below, or anything on the page.** The page changes first, and the maintainer agrees to it.

## 3. Break it

A second agent gets the page and the code, but not the tests. It breaks the code in about ten ways, one at a time. If the tests miss a break, an agent fixes the tests and tries that break again.

The maintainer doesn't read the tests, so this is how they know that the tests work.

## 4. Reshape it, then review it

1. The architect reads the whole branch and asks "would we write it this way if we started today?" Anything that's only there because of the order it was built in goes.
2. A fresh agent reviews the branch with the page and the constitution, and no history. It looks for bugs, broken rules, and anything that differs from the page.
3. The architect fixes what the reviewer finds before the maintainer sees the branch.

## 5. Read the branch

The maintainer reads the branch once, as a whole.

| Read                                                                    | Skip                                              |
| ----------------------------------------------------------------------- | ------------------------------------------------- |
| The main function of each layer, beside the page's pseudocode           | Each commit                                       |
| Public types, and the messages that clients get                         | The tests                                         |
| Any code that could lose data, repeat it, or send it in the wrong order | Charts, adapters, and glue, once their tests pass |
| The report                                                              | Anything that lint checks                         |

The architect's report fits on one screen, and says:

- Whether each rule held, and how often each hard event happened in the tests.
- How many breaks the tests caught, and what changed after a miss.
- Where the code differs from the page, and why.
- Which tests, lint rules, or limits the branch removes or weakens.
- What nobody has tested.

Pushing the branch, opening its pull request, and merging it each wait for the maintainer's yes.

## Where a rule lives

A rule goes in the first of these that can hold it:

1. The compiler, so a mistake doesn't build.
2. Lint, such as what each layer can import.
3. A test.
4. The [constitution](constitution.md), which the reviewer checks.

A correction that the maintainer makes twice becomes one of these rules.

Names, and how the API feels to use, are the maintainer's taste. The page settles them before any code.
