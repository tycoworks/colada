# Development

After [forking the repo from GitHub](https://help.github.com/articles/fork-a-repo) and [installing pnpm](https://pnpm.io/installation):

```shell
git clone https://github.com/(your-name-here)/colada
cd colada
pnpm install
```

## Building

Run [**tsdown**](https://tsdown.dev) locally to build source files from `src/` into output files in `dist/`:

```shell
pnpm build
```

Name a package and add `--watch` to rebuild it as you save its files:

```shell
pnpm --filter @tycoworks/colada build --watch
```

## Formatting

[Prettier](https://prettier.io) is used to format code.
It should be applied automatically when you save files in VS Code or make a Git commit.

To manually reformat all files, you can run:

```shell
pnpm format --write
```

## Linting

This package includes several forms of linting to enforce consistent code quality and styling.
Each should be shown in VS Code, and can be run manually on the command-line:

- `pnpm lint` ([ESLint](https://eslint.org) with [typescript-eslint](https://typescript-eslint.io)): Lints JavaScript and TypeScript files
- `pnpm lint:proto` ([Buf](https://buf.build/docs/lint)): Lints the contract in `packages/protocol/`
- `pnpm lint:unused` ([knip](https://knip.dev)): Finds exports, files, and dependencies that nothing uses

Read the individual documentation for each linter to understand how it can be configured and used best.

For example, ESLint can be run with `--fix` to auto-fix some lint rule complaints:

```shell
pnpm run lint --fix
```

Note that you'll need to run `pnpm build` before `pnpm lint` so that lint rules which check the file system can pick up on any built files.

## Testing

Run each package's tests, once everything is built:

```shell
pnpm test
```

The tests of colada need [Helm](https://helm.sh).

The tests that read a database are skipped unless you name one.
They create a database of their own and drop it at the end, so give them a Materialize that holds nothing you need:

```shell
docker run --detach --name colada-tests --publish 127.0.0.1:6875:6875 materialize/materialized:v26.49.0
```

Once it has started, which takes a few seconds, run the tests on it:

```shell
DATABASE_HOST=127.0.0.1 DATABASE_PORT=6875 DATABASE_USER=materialize DATABASE_PASSWORD= DATABASE_NAME=materialize pnpm test
```

CI also installs the hello example on a small cluster made with [kind](https://kind.sigs.k8s.io), then asks it for its greetings.
The `deploy` job in [`ci.yaml`](workflows/ci.yaml) has each step.

## Type Checking

You should be able to see suggestions from [TypeScript](https://typescriptlang.org) in your editor for all open files.

However, it can be useful to run the TypeScript command-line (`tsc`) to type check every package:

```shell
pnpm typecheck
```

Add `--watch` to keep the type checker running in a watch mode that updates the display as you save files:

```shell
pnpm typecheck --watch
```

## Releasing

Give every package the same version, on a branch of its own:

```shell
git switch --create release
pnpm version --recursive 0.1.0-alpha.1
git commit --all --message "chore: release 0.1.0-alpha.1"
git push origin release
```

Open a pull request for it, since `main` only takes commits that have passed CI.
Then move `main` to that commit, and push a tag with the version:

```shell
git push origin release:main
git tag v0.1.0-alpha.1
git push origin v0.1.0-alpha.1
```

The tag starts [`release.yaml`](workflows/release.yaml), which runs CI, then publishes the images, the Helm chart, and the npm packages.
It also drafts a GitHub release, for you to edit and publish.
