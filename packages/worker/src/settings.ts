// The worker's settings, which its chart writes as environment variables
import { CONNECTOR_CLIENT, SERVICE } from "@tycoworks/colada-common";

export const SETTINGS = SERVICE.extend(CONNECTOR_CLIENT.shape);
