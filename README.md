<p align="center">
  <img src="docs/assets/logo.svg" alt="Colada logo" width="200">
</p>

<h1 align="center">Colada</h1>

<p align="center">Durable, streaming apps in TypeScript, over the data you already have.</p>

Colada builds durable, streaming apps in TypeScript over the databases you already run. You bind
your tables and views, write each change as a workflow, and name what clients can read and do.
Colada runs each workflow on your durable execution platform, such as Restate, and serves each read
live from your streaming database, such as Materialize. It never creates or changes the databases
it binds to.

## Status

Early, with no code yet. The first version comes from the SDK built inside
[positions-app](https://github.com/tycoworks/positions-app), the example app.

## Licence

Dual-licensed under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
