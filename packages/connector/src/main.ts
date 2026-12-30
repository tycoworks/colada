import { runService } from "@tycoworks/colada-common";
import { serve } from "./api/server.ts";
import { materialize } from "./platforms/materialize.ts";
import { SETTINGS, toDatabase } from "./settings.ts";

await runService(SETTINGS, (settings) =>
	serve(settings.PORT, materialize(toDatabase(settings))),
);
