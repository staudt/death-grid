import type { GameMap } from '../src/world/map';
import { sentryFacing } from '../src/game/route';

export interface GridView {
  x: number;
  y: number;
  scale: number;
  col: number;
  row: number;
  heights: boolean;
  markers: boolean;
  painting: boolean;
}

export function drawGrid(canvas: HTMLCanvasElement, map: GameMap, view: GridView) {
  const ctx = canvas.getContext('2d')!;
  const { x, y, scale: s, col, row, heights, markers } = view;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(x, y);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '12px Consolas, monospace';
  const firstX = Math.max(0, Math.floor(-x / s));
  const firstY = Math.max(0, Math.floor(-y / s));
  const endX = Math.min(map.w, Math.ceil((w - x) / s));
  const endY = Math.min(map.h, Math.ceil((h - y) / s));
  const gap = s > 10 ? 1 : 0.5;
  for (let cy = firstY; cy < endY; cy++) {
    for (let cx = firstX; cx < endX; cx++) {
      const i = map.idx(cx, cy);
      const z = map.floorZ[i];
      const top = map.ceilZ[i];
      const left = cx * s;
      const up = cy * s;
      if (heights) {
        const light = Math.max(18, Math.min(70, 34 + z * 13));
        ctx.fillStyle = top <= z ? '#151923' : 'hsl(' + (z < 0 ? 221 : 181) + ' 33% ' + light + '%)';
      } else {
        ctx.fillStyle = top <= z ? '#151923' : z > 0 ? '#596c81' : z < 0 ? '#203b60' : top === Infinity ? '#212d39' : '#354859';
      }
      ctx.fillRect(left, up, s - gap, s - gap);
      if (map.doorAt[i] !== -1) {
        const door = map.doors[map.doorAt[i]];
        ctx.fillStyle = '#ffbb61';
        if (door.planeY) ctx.fillRect(left, up + s * 0.43, s, s * 0.14);
        else ctx.fillRect(left + s * 0.43, up, s * 0.14, s);
      }
      if (heights && z !== 0 && s >= 15) {
        ctx.fillStyle = z >= 2 ? '#11242b' : '#fff';
        ctx.fillText(String(+z.toFixed(2)), left + s / 2, up + s / 2, s - 3);
      } else if (view.painting && !heights && s >= 14 && map.doorAt[i] < 0) {
        const brush = map.data.rows[cy][cx];
        if (brush && brush !== '.' && !map.data.brushes[brush]?.entity) {
          ctx.fillStyle = '#e6f2ff';
          ctx.fillText(brush, left + s / 2, up + s / 2);
        }
      }
    }
  }
  ctx.fillStyle = '#94a6b8';
  const step = s >= 28 ? 1 : s >= 14 ? 2 : 5;
  for (let i = 0; i < map.w; i += step) ctx.fillText(String(i), (i + 0.5) * s, -14);
  for (let i = 0; i < map.h; i += step) ctx.fillText(String(i), -15, (i + 0.5) * s);
  for (const e of map.data.edges ?? []) {
    ctx.strokeStyle = map.data.edgeBrushes?.[e.brush].door ? '#ffbb61' : '#80d3ff';
    const brush = map.edgeBrushes[map.edgeAtSlot(map.edgeSlot(e.x, e.y, e.side))];
    ctx.lineWidth = Math.max(3, s * (brush.thickness || 0.09));
    ctx.beginPath();
    ctx.moveTo(e.x * s, e.y * s);
    ctx.lineTo((e.x + Number(e.side === 'n')) * s, (e.y + Number(e.side === 'w')) * s);
    ctx.stroke();
  }
  if (markers) {
    const r = Math.max(2, Math.min(12, s * 0.26));
    for (const e of map.entities) {
      ctx.save();
      ctx.translate(e.x * s, e.y * s);
      ctx.strokeStyle = '#0d141b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (e.type === 'player_start') {
        ctx.fillStyle = '#70f0c1';
        ctx.rotate(e.angle ?? 0);
        ctx.moveTo(r * 1.5, 0);
        ctx.lineTo(-r, r);
        ctx.lineTo(-r * 0.5, 0);
        ctx.lineTo(-r, -r);
        ctx.closePath();
      } else if (e.type === 'prop') {
        ctx.fillStyle = '#b8c5d2';
        ctx.rect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      } else if (e.type === 'encounter') {
        ctx.fillStyle = '#c5a3ff';
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
      } else if (e.type === 'exit') {
        ctx.fillStyle = '#75e6ff';
        ctx.moveTo(-r, -r);
        ctx.lineTo(r, -r * 0.45);
        ctx.lineTo(-r * 0.65, r * 0.1);
        ctx.lineTo(-r * 0.65, r);
        ctx.lineTo(-r, r);
        ctx.closePath();
      } else if (e.type === 'secret') {
        ctx.fillStyle = '#f5e663';
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          const d = k % 2 ? r * 0.45 : r;
          ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        ctx.closePath();
      } else {
        ctx.fillStyle = e.type === 'pickup' ? '#ffcb73' : '#ff7d85';
        ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      }
      // Ambushers are hidden until sprung: draw them hollow.
      if (e.type === 'zombie_spawn' && e.ambush === true) ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      if (e.type === 'zombie_spawn') {
        // Where the idle enemy looks; dashed while it defaults to its encounter.
        const a = sentryFacing(e, map.entities);
        ctx.beginPath();
        ctx.setLineDash(typeof e.angle === 'number' ? [] : [2, 2]);
        ctx.moveTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
        ctx.lineTo(Math.cos(a) * r * 1.9, Math.sin(a) * r * 1.9);
        ctx.strokeStyle = '#ff7d85';
        ctx.lineWidth = Math.max(1.5, r * 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const light of map.data.lights) {
      ctx.fillStyle = '#ffe693';
      ctx.fillText('✦', light.x * s, light.y * s);
    }
  }
  ctx.fillStyle = '#70f0c126';
  ctx.fillRect(col * s, row * s, s, s);
  ctx.strokeStyle = '#70f0c1';
  ctx.lineWidth = 2;
  const inset = Math.min(3, s / 4);
  ctx.strokeRect(col * s + inset, row * s + inset, s - inset * 2, s - inset * 2);
}
