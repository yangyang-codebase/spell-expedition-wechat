import { getWeChatApi, WeChatAdapter } from "./platform/WeChatAdapter";
import { startValidationShell } from "./shell/startValidationShell";

startValidationShell(new WeChatAdapter(getWeChatApi()));
