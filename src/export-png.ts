import type { ProjectChart } from './project-rows';
import {
  buildScale,
  formatMinutes,
  formatNumber,
  formatTick,
  formatTokens,
} from './display.ts';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.arcTo(x + width, y, x + width, y + radius, radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  ctx.lineTo(x + radius, y + height);
  ctx.arcTo(x, y + height, x, y + height - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** Render the current meter panel to a PNG and trigger a download. */
export function exportMeterPNG(chart: ProjectChart, scope: string): void {
  const { rows: projects, providerA, providerB, showTokens } = chart;
  if (!projects.length) return;

  const DPR = 2;
  const W = 880;
  const PX = 28, PT = 84, PB = 28;
  const ROW_H = 58, GAP = 8;
  const H = PT + projects.length * (ROW_H + GAP) - GAP + PB;

  const canvas = document.createElement('canvas');
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DPR, DPR);

  roundRect(ctx, 0, 0, W, H, 14);
  ctx.fillStyle = '#f9f8f4';
  ctx.fill();
  ctx.strokeStyle = '#cfcec8';
  ctx.lineWidth = 1;
  ctx.stroke();

  const { axisMax, ticks } = buildScale(projects[0].totalMinutes);
  const cL = PX, cR = W - PX;
  const cW = cR - cL;

  ctx.font = `600 15px 'Space Grotesk', system-ui`;
  ctx.fillStyle = '#1b1b19';
  ctx.fillText('meter   /   ' + scope, cL, 30, 500);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#253bc9';
  ctx.fillText(providerA, cR - (providerB ? 150 : 0), 30, 139);
  if (providerB) {
    ctx.fillStyle = '#b33412';
    ctx.fillText(providerB, cR, 30, 139);
  }

  ctx.font = `11px 'JetBrains Mono', monospace`;
  ctx.fillStyle = '#585854';
  ctx.textAlign = 'center';
  for (const tick of ticks) {
    const x = cL + (tick / axisMax) * cW;
    ctx.fillText(formatTick(tick), x, PT - 18);
    ctx.strokeStyle = '#cfcec8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, PT - 13);
    ctx.lineTo(x, PT - 9);
    ctx.stroke();
  }

  ctx.strokeStyle = '#cfcec8';
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.6;
  for (const tick of ticks) {
    const x = cL + (tick / axisMax) * cW;
    ctx.beginPath();
    ctx.moveTo(x, PT);
    ctx.lineTo(x, H - PB);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  projects.forEach((project, index) => {
    const y = PT + index * (ROW_H + GAP);
    const unit = cW / axisMax;

    roundRect(ctx, cL, y, cW, ROW_H, 9);
    ctx.fillStyle = '#eae9e3';
    ctx.fill();
    ctx.strokeStyle = '#cfcec8';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#253bc9';
    ctx.fillRect(cL, y + ROW_H - 6, project.minutesA * unit, 6);
    ctx.fillStyle = '#b33412';
    ctx.fillRect(cL + project.minutesA * unit, y + ROW_H - 6, project.minutesB * unit, 6);
    ctx.restore();

    const mid = y + ROW_H / 2 + 2;
    ctx.textAlign = 'left';
    ctx.font = `500 14px 'Space Grotesk', system-ui`;
    ctx.fillStyle = '#1b1b19';
    const maxNameWidth = providerB ? 245 : 410;
    let name = project.name.slice(0, 100);
    while (name.length > 3 && ctx.measureText(name).width > maxNameWidth) {
      name = name.slice(0, -1);
    }
    if (name !== project.name) name += '…';
    ctx.fillText(name, cL + 12, mid, maxNameWidth);

    ctx.font = `500 13px 'JetBrains Mono', monospace`;
    ctx.fillStyle = '#1b1b19';
    ctx.textAlign = 'right';
    if (providerB) {
      ctx.fillStyle = '#253bc9';
      ctx.fillText(formatMinutes(project.minutesA), cL + 346, mid, 80);
      ctx.fillStyle = '#b33412';
      ctx.fillText(formatMinutes(project.minutesB), cL + 442, mid, 80);
    }
    ctx.fillStyle = '#1b1b19';
    ctx.fillText(formatMinutes(project.totalMinutes), cR - (showTokens ? 276 : 148), mid, 94);
    ctx.fillText(formatNumber(project.totalPrompts) + ' prompts', cR - (showTokens ? 140 : 12), mid, 126);
    if (showTokens) ctx.fillText(formatTokens(project.totalTokens ?? 0) + ' tokens', cR - 12, mid, 120);
  });

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'meter.png';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 'image/png');
}
