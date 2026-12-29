import { runService } from "@tycoworks/colada-common";
import { serve } from "./api/server.ts";
import { materialize } from "./database/materialize.ts";
import { SETTINGS, toDatabase } from "./settings.ts";

await runService(SETTINGS, (settings) =>
	serve(settings.PORT, materialize(toDatabase(settings))),
);
