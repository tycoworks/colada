// A service's log. Each entry is a line of JSON on standard output, where Kubernetes collects it.
import { pino } from "pino";

export const log = pino();
