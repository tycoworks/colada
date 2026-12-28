// Refuses a filter that has a variable the client could leave out. GraphQL would drop that part of the filter, so
// more rows would match than the client meant.
import type { GatewayPlugin } from "@graphql-hive/gateway-runtime";
import {
	GraphQLError,
	Kind,
	type ASTVisitor,
	type ValidationContext,
	type VariableDefinitionNode,
} from "graphql";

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
			for (const { node, type, parentType } of usages) {
				const name = node.name.value;
				// GraphQL knows no type for a variable inside JSON
				const isWholeArgument = type && !parentType;
				if (optional.has(name) && !isWholeArgument) {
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
