// Refuses a filter that has a variable the client could leave out. GraphQL would drop that part of the filter, so
// more rows would match than the client meant.
import type { GatewayPlugin } from "@graphql-hive/gateway-runtime";
import {
	getNamedType,
	GraphQLError,
	Kind,
	type ASTVisitor,
	type ValidationContext,
	type VariableDefinitionNode,
} from "graphql";
import { isFilterType } from "./schema.ts";

export const checkVariables: GatewayPlugin = {
	onValidate: ({ addValidationRule }) => {
		addValidationRule(refuseOptionalVariables);
	},
};

function refuseOptionalVariables(context: ValidationContext): ASTVisitor {
	return {
		OperationDefinition: (operation) => {
			const optional = new Set(
				operation.variableDefinitions
					?.filter(canBeLeftOut)
					.map(({ variable }) => variable.name.value),
			);
			const usages = context.getRecursiveVariableUsages(operation);
			for (const { node, parentType } of usages) {
				const name = node.name.value;
				if (optional.has(name) && isFilterType(getNamedType(parentType))) {
					const problem = `The filter's variable '$${name}' needs a type that ends in '!', or a default`;
					context.reportError(new GraphQLError(problem, { nodes: node }));
				}
			}
		},
	};
}

function canBeLeftOut({ type, defaultValue }: VariableDefinitionNode): boolean {
	return type.kind !== Kind.NON_NULL_TYPE && !defaultValue;
}
