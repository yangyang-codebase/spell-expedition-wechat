import { getWeChatApi, WeChatAdapter } from "./platform/WeChatAdapter";
import { GameController } from "./game";

new GameController(new WeChatAdapter(getWeChatApi())).start();
