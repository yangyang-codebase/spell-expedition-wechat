import type { UiViewport } from "../ui/UiLayout";
import { calculateComplianceLayout, type ComplianceLayout } from "./ComplianceLayout";
import type { CompliancePanelKind } from "./ComplianceState";

const TEXT = "#e8e9f2";
const MUTED = "#c0bfd0";

export class ComplianceRenderer {
  constructor(
    private readonly context: CanvasRenderingContext2D,
    private viewport: UiViewport,
  ) {}

  resize(viewport: UiViewport): void {
    this.viewport = viewport;
  }

  getLayout(kind: CompliancePanelKind): ComplianceLayout {
    return calculateComplianceLayout(kind, this.viewport);
  }

  render(kind: CompliancePanelKind): ComplianceLayout {
    const layout = this.getLayout(kind);
    const context = this.context;
    context.save();
    context.setTransform(layout.pixelScale, 0, 0, layout.pixelScale, 0, 0);
    context.fillStyle = "rgba(3, 3, 9, 0.78)";
    context.fillRect(0, 0, layout.width, layout.height);
    roundedRect(context, layout.panel.x, layout.panel.y, layout.panel.width, layout.panel.height, 12);
    context.fillStyle = "rgba(19, 17, 31, 0.99)";
    context.fill();
    context.strokeStyle = "#b28bd5";
    context.lineWidth = 1.5;
    context.stroke();

    context.textBaseline = "middle";
    context.textAlign = "center";
    context.fillStyle = TEXT;
    context.font = "700 17px system-ui, sans-serif";
    context.fillText(kind === "age_rating" ? "适龄提示" : "隐私保护指引", layout.width / 2, layout.panel.y + 34);
    context.fillStyle = MUTED;
    context.font = "12px system-ui, sans-serif";
    layout.bodyLines.forEach((line, index) => {
      context.fillText(line, layout.width / 2, layout.panel.y + 94 + index * 28);
    });

    for (const button of layout.buttons) {
      roundedRect(context, button.rect.x, button.rect.y, button.rect.width, button.rect.height, 8);
      context.fillStyle = "rgba(36, 30, 50, 0.98)";
      context.fill();
      context.strokeStyle = "#d4b078";
      context.lineWidth = 1;
      context.stroke();
      context.fillStyle = TEXT;
      context.font = "600 13px system-ui, sans-serif";
      context.fillText(button.label, button.rect.x + button.rect.width / 2, button.rect.y + button.rect.height / 2);
    }
    context.restore();
    return layout;
  }
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.arcTo(x + width, y, x + width, y + radius, radius);
  context.lineTo(x + width, y + height - radius);
  context.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  context.lineTo(x + radius, y + height);
  context.arcTo(x, y + height, x, y + height - radius, radius);
  context.lineTo(x, y + radius);
  context.arcTo(x, y, x + radius, y, radius);
  context.closePath();
}
