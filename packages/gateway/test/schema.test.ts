// The GraphQL schema that clients see, whose names they write in their requests and generate types from
import {
	buildClientSchema,
	getIntrospectionQuery,
	printSchema,
	type IntrospectionQuery,
} from "graphql";
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { startGateway } from "./gateway.ts";

const SCHEMA = `
enums:
  trade_status: [Pending, Booked]

sources:
  positions:
    primary_key: instrument_id
    columns: { instrument_id: int4, symbol: text }
  trades:
    primary_key: id
    columns: { id: uuid, instrument_id: int4, status: trade_status }
    foreign_keys:
      instrument_id: { source: positions, column: instrument_id }

api:
  positions:
    source: positions
    serve: [query, subscription]
  trades:
    source: trades
    serve: [query]
`;

const EXPECTED = `
type Query {
  positions(where: positions_bool_exp, order_by: [positions_order_by!], limit: Int, offset: Int): [positions!]!
  trades(where: trades_bool_exp, order_by: [trades_order_by!], limit: Int, offset: Int): [trades!]!
}

type Subscription {
  positions(where: positions_bool_exp, order_by: [positions_order_by!], limit: Int, offset: Int): [positions_update!]!
}

scalar uuid

type positions {
  instrument_id: Int!
  symbol: String
  trades(where: trades_bool_exp, order_by: [trades_order_by!], limit: Int, offset: Int): [trades!]!
}

type trades {
  id: uuid!
  instrument_id: Int
  status: trade_status
  positions: positions
}

type positions_update {
  operation: row_operation!
  key: Int!
  data: positions
  trades(where: trades_bool_exp, order_by: [trades_order_by!], limit: Int, offset: Int): [trades_update!]!
}

type trades_update {
  operation: row_operation!
  key: uuid!
  data: trades
}

enum trade_status {
  Pending
  Booked
}

enum row_operation {
  INSERT
  UPDATE
  DELETE
}

enum order_by {
  asc
  asc_nulls_first
  asc_nulls_last
  desc
  desc_nulls_first
  desc_nulls_last
}

input Int_comparison_exp {
  _eq: Int
  _neq: Int
  _gt: Int
  _gte: Int
  _lt: Int
  _lte: Int
  _in: [Int!]
  _nin: [Int!]
  _is_null: Boolean
}

input String_comparison_exp {
  _eq: String
  _neq: String
  _gt: String
  _gte: String
  _lt: String
  _lte: String
  _in: [String!]
  _nin: [String!]
  _is_null: Boolean
  _like: String
  _nlike: String
  _ilike: String
  _nilike: String
  _regex: String
  _nregex: String
  _iregex: String
  _niregex: String
}

input uuid_comparison_exp {
  _eq: uuid
  _neq: uuid
  _gt: uuid
  _gte: uuid
  _lt: uuid
  _lte: uuid
  _in: [uuid!]
  _nin: [uuid!]
  _is_null: Boolean
}

input trade_status_comparison_exp {
  _eq: trade_status
  _neq: trade_status
  _gt: trade_status
  _gte: trade_status
  _lt: trade_status
  _lte: trade_status
  _in: [trade_status!]
  _nin: [trade_status!]
  _is_null: Boolean
}

input positions_bool_exp {
  instrument_id: Int_comparison_exp
  symbol: String_comparison_exp
  _and: [positions_bool_exp!]
  _or: [positions_bool_exp!]
  _not: positions_bool_exp
}

input trades_bool_exp {
  id: uuid_comparison_exp
  instrument_id: Int_comparison_exp
  status: trade_status_comparison_exp
  _and: [trades_bool_exp!]
  _or: [trades_bool_exp!]
  _not: trades_bool_exp
}

input positions_order_by @oneOf {
  instrument_id: order_by
  symbol: order_by
}

input trades_order_by @oneOf {
  id: order_by
  instrument_id: order_by
  status: order_by
}
`;

const Answer = z.object({ data: z.custom<IntrospectionQuery>() });

await test("a schema has each view's types, with only its key never null", async () => {
	// Nothing here reads a row, so there's no connector
	const gateway = await startGateway(SCHEMA, "http://localhost:1");
	const answer = await gateway.query(getIntrospectionQuery({ oneOf: true }));
	await gateway.stop();
	const { data } = Answer.parse(answer);
	assert.equal(printSchema(buildClientSchema(data)), EXPECTED.trim());
});
