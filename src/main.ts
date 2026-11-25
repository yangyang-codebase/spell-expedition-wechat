import { WebAdapter } from "./platform/WebAdapter";
import { startValidationShell } from "./shell/startValidationShell";

startValidationShell(new WebAdapter());
