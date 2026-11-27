export const PRIVACY_ACK_STORAGE_KEY = "black_rogue_privacy_ack_v1";

export type CompliancePanelKind = "age_rating" | "privacy";

export interface ComplianceStoragePort {
  getLocalValue<Value>(key: string): Value | null;
  setLocalValue<Value>(key: string, value: Value): void;
}

export class ComplianceState {
  private panelValue: CompliancePanelKind | undefined;

  constructor(private readonly storage: ComplianceStoragePort) {
    this.panelValue = this.hasAcknowledgedPrivacy() ? undefined : "privacy";
  }

  get panel(): CompliancePanelKind | undefined {
    return this.panelValue;
  }

  openAgeRating(): void {
    this.panelValue = "age_rating";
  }

  openPrivacy(): void {
    this.panelValue = "privacy";
  }

  closeAgeRating(): void {
    if (this.panelValue === "age_rating") this.panelValue = undefined;
  }

  acknowledgePrivacy(): void {
    try {
      this.storage.setLocalValue(PRIVACY_ACK_STORAGE_KEY, true);
    } catch {
      // A storage failure must not trap the player behind the notice.
    }
    this.panelValue = undefined;
  }

  private hasAcknowledgedPrivacy(): boolean {
    try {
      return this.storage.getLocalValue<unknown>(PRIVACY_ACK_STORAGE_KEY) === true;
    } catch {
      return false;
    }
  }
}
