# Constitution

- **Invent as little as possible.** Use the standard tool before building a mechanism of our own. Logic runs on a stock platform as a function or config, never in a service of our own.
- **Work over the user's own infrastructure.** colada works over an existing Postgres, streaming database, and durable execution platform.
- **Explicit first.** Code starts explicit, and conventions and defaults come later, as a layer on top.
- **Name each type.** No `Partial` or `Omit`. A type that drops parts of another is a sign the types are wrong, so that shape gets a type of its own.
- **Build in layers.** Each layer uses only the public API of the one below and knows nothing of the ones above, so an app can drop down a layer when the one above doesn't fit.
- **Safe by construction**, from TigerBeetle's [Tiger Style](https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md). Safety comes first, then performance, then the developer's experience. Assertions check arguments, return values, and invariants, and a failed one stops the process. Everything has an explicit limit, and every error is handled.
- **When unsure, follow the [twelve-factor app](https://12factor.net).**
