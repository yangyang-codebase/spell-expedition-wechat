import { WebAdapter } from "./platform/WebAdapter";
import { GameController } from "./game";

new GameController(new WebAdapter()).start();
