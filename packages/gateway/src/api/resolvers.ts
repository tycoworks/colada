// Answers what clients ask of the app's GraphQL schema, through the connector
import type {
	IFieldResolver,
	IFieldResolverOptions,
	IResolvers,
} from "@graphql-tools/utils";
import { Operation } from "@tycoworks/colada-common";
import type { FieldNode, GraphQLResolveInfo } from "graphql";
import { servedWith } from "../config/sources.ts";
import type { Source } from "../config/types.ts";
import type { Changes, Connector, Row } from "../connector.ts";
import { selectLists, type Lists } from "../sql/lists.ts";
import type { Arguments } from "./arguments.ts";
import { customScalars } from "./scalars.ts";
import {
	ROOT_TYPES,
	RowOperation,
	UpdateField,
	updateTypeName,
} from "./schema.ts";
import { selectedLists, subfields } from "./selection.ts";
import { toObjects } from "./tree.ts";

type QueryResolver = IFieldResolver<unknown, unknown, Arguments>;
type SubscriptionResolver = IFieldResolverOptions<unknown, unknown, Arguments>;

export function buildResolvers(
	sources: Source[],
	connector: Connector,
): IResolvers {
	return {
		...scalarResolvers(sources),
		...rootResolvers(Operation.Query, sources, (source) =>
			queryResolver(source, connector),
		),
		...rootResolvers(Operation.Subscription, sources, (source) =>
			subscriptionResolver(source, connector),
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
function queryResolver(source: Source, connector: Connector): QueryResolver {
	return async (_parent, args, _context, info) => {
		const lists = selectedLists(source, args, info, info.fieldNodes);
		const signal = info.getAbortSignal();
		const rows = await connector.query(selectLists(lists), signal);
		return toObjects(lists, rows);
	};
}

// Gives a source's rows, then every change to them
function subscriptionResolver(
	source: Source,
	connector: Connector,
): SubscriptionResolver {
	return {
		async *subscribe(_parent, args, _context, info) {
			const fields = dataFields(source, info);
			const lists = selectedLists(source, args, info, fields);
			const signal = info.getAbortSignal();
			const key = [source.key.name];
			const messages = connector.subscribe(selectLists(lists), key, signal);
			for await (const changes of messages) {
				yield toUpdates(changes, lists);
			}
		},
		// What subscribe yields is what clients get
		resolve: (updates) => updates,
	};
}

// A subscription selects its columns one level down from a query, in each update's data
function dataFields(source: Source, info: GraphQLResolveInfo): FieldNode[] {
	return subfields(info, updateTypeName(source.name), info.fieldNodes).filter(
		(field) => field.name.value === UpdateField.Data,
	);
}

function toUpdates({ inserts, updates, deletes }: Changes, lists: Lists) {
	const [{ source }] = lists;
	const updatesOf = (operation: RowOperation, rows: Row[]) =>
		toObjects(lists, rows).map((object) => ({
			[UpdateField.Operation]: operation,
			[UpdateField.Key]: object[source.key.name],
			[UpdateField.Data]: operation === RowOperation.Delete ? null : object,
		}));
	return [
		...updatesOf(RowOperation.Insert, inserts),
		...updatesOf(RowOperation.Update, updates),
		...updatesOf(RowOperation.Delete, deletes),
	];
}
