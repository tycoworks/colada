// Answers what clients ask of the app's GraphQL schema, through the connector
import type {
	IFieldResolver,
	IFieldResolverOptions,
	IResolvers,
} from "@graphql-tools/utils";
import { Operation } from "@tycoworks/colada-common";
import { GraphQLError } from "graphql";
import { servedWith } from "../config/sources.ts";
import type { Source } from "../config/types.ts";
import { InvalidArgumentsError } from "../database/arguments.ts";
import type { Connector } from "../database/connector.ts";
import { query, subscribe } from "../nesting/operations.ts";
import type { ArgumentValues } from "./arguments.ts";
import { createMetrics, type Metrics } from "./metrics.ts";
import { customScalars } from "./scalars.ts";
import { ROOT_TYPES } from "./schema.ts";
import { queriedSelection, subscribedSelection } from "./selection.ts";

type QueryResolver = IFieldResolver<unknown, unknown, ArgumentValues>;
type SubscriptionResolver = IFieldResolverOptions<
	unknown,
	unknown,
	ArgumentValues
>;

export function buildResolvers(
	sources: Source[],
	connector: Connector,
): IResolvers {
	const metrics = createMetrics();
	return {
		...scalarResolvers(sources),
		...rootResolvers(Operation.Query, sources, (source) =>
			queryResolver(source, connector, metrics),
		),
		...rootResolvers(Operation.Subscription, sources, (source) =>
			subscriptionResolver(source, connector, metrics),
		),
	};
}

function scalarResolvers(sources: Source[]): IResolvers {
	return Object.fromEntries(
		customScalars(sources).map((scalar) => [scalar.name, scalar]),
	);
}

// An operation's resolvers, one for each source that serves it. The schema has no type for one that none do.
function rootResolvers(
	operation: Operation,
	sources: Source[],
	resolverOf: (source: Source) => QueryResolver | SubscriptionResolver,
): IResolvers {
	const served = servedWith(operation, sources);
	if (served.length === 0) {
		return {};
	}
	const resolvers = Object.fromEntries(
		served.map((source) => [source.name, resolverOf(source)]),
	);
	return { [ROOT_TYPES[operation]]: resolvers };
}

// Gives a source's rows, as they are now
function queryResolver(
	source: Source,
	connector: Connector,
	metrics: Metrics,
): QueryResolver {
	return metrics.query(source.name, async (_parent, args, _context, info) => {
		try {
			const selection = queriedSelection(source, args, info);
			const signal = info.getAbortSignal();
			return await query(source, selection, connector, signal);
		} catch (error) {
			throw toGraphQLError(error);
		}
	});
}

// Gives a source's rows, then every change to them
function subscriptionResolver(
	source: Source,
	connector: Connector,
	metrics: Metrics,
): SubscriptionResolver {
	return {
		subscribe: metrics.subscription(
			source.name,
			async function* (_parent, args, _context, info) {
				try {
					const selection = subscribedSelection(source, args, info);
					const signal = info.getAbortSignal();
					yield* subscribe(source, selection, connector, signal);
				} catch (error) {
					throw toGraphQLError(error);
				}
			},
		),
		// What subscribe yields is what clients get
		resolve: (updates) => updates,
	};
}

// Tells the client why its arguments can't be used. Any other failure stays as it is.
function toGraphQLError(error: unknown): unknown {
	return error instanceof InvalidArgumentsError
		? new GraphQLError(error.message)
		: error;
}
