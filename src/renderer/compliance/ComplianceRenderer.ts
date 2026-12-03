import { RUIN, bodyFont, drawButton, drawPanel, drawRuneDivider, titleFont, withAlpha } from "../theme";
import type { UiViewport } from "../ui/UiLayout";
import { calculateComplianceLayout, type ComplianceLayout } from "./ComplianceLayout";
import type { CompliancePanelKind } from "./ComplianceState";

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
    context.fillStyle = "rgba(6, 4, 3, 0.8)";
    context.fillRect(0, 0, layout.width, layout.height);
    drawPanel(context, layout.panel, { chamfer: 8, fill: withAlpha(RUIN.soot, 0.98) });

    context.textBaseline = "middle";
    context.textAlign = "center";
    context.fillStyle = RUIN.bone;
    context.font = titleFont(18);
    const centerX = layout.panel.x + layout.panel.width / 2;
    context.fillText(kind === "age_rating" ? "适龄提示" : "隐私保护指引", centerX, layout.panel.y + 32);
    drawRuneDivider(context, centerX, layout.panel.y + 52, Math.min(200, layout.panel.width * 0.5));
    if (kind === "age_rating") {
      context.font = bodyFont(22, 800);
      context.fillStyle = RUIN.goldBright;
      context.fillText("12+", centerX, layout.panel.y + 82);
    }
    context.fillStyle = withAlpha(RUIN.bone, 0.88);
    context.font = bodyFont(12);
    const bodyTop = layout.panel.y + (kind === "age_rating" ? 118 : 86);
    layout.bodyLines.forEach((line, index) => {
      context.fillText(line, centerX, bodyTop + index * 26, layout.panel.width - 36);
    });

    for (const button of layout.buttons) {
      drawButton(context, button.rect, button.label, { style: "primary", fontSize: 15 });
    }
    context.restore();
    return layout;
  }
}
