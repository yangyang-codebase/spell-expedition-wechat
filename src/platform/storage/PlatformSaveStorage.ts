import type { IPlatformAdapter } from "../IPlatformAdapter";
import type { SaveData, SaveStoragePort } from "../../core/meta";

export class PlatformSaveStorage implements SaveStoragePort {
  constructor(private readonly platform: Pick<IPlatformAdapter, "getLocalValue" | "setLocalValue">) {}

  read(key: string): unknown {
    try {
      return this.platform.getLocalValue<unknown>(key);
    } catch {
      return null;
    }
  }

  write(key: string, value: SaveData): void {
    this.platform.setLocalValue(key, value);
  }
}
