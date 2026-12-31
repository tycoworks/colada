<p align="center">
  <img src="docs/assets/logo.svg" alt="Colada logo" width="96">
</p>

<h1 align="center">Colada</h1>

<p align="center">
  <a href="https://github.com/tycoworks/colada/actions/workflows/ci.yaml"><img src="https://github.com/tycoworks/colada/actions/workflows/ci.yaml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@tycoworks/colada"><img src="https://img.shields.io/npm/v/@tycoworks/colada" alt="Latest version on npm"></a>
  <a href="#licence"><img src="https://img.shields.io/badge/licence-MIT%20or%20Apache%202.0-blue" alt="Licence: MIT or Apache 2.0"></a>
</p>

Build durable streaming backends in TypeScript.

> [!NOTE]
> Colada is in alpha, so it's not yet recommended for production use.

<!-- home page: start -->

Colada is a backend framework for building durable streaming applications in TypeScript. It uses the data and platforms you already have, such as [Materialize](https://materialize.com) for streaming and [Restate](https://restate.dev) for durable execution.

## Features

- Durable triggers on incrementally updated views
- Durable functions that clients can call
- GraphQL queries and subscriptions
- TypeScript SDK with type-safe Drizzle queries
- Prometheus metrics and OpenTelemetry traces
- Kubernetes deployment with a single Helm chart

<!-- home page: end -->

## Licence

Dual-licensed under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.
