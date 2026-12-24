import { Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { color, dFdx, dFdy, float, mix, positionWorld, vec2 } from 'three/tsl';
import { scene as config } from '../config/view';

/**
 * Share of a pixel covered by grid lines, 0..1. Lines thinner than a pixel are drawn one pixel wide and
 * proportionally fainter, so the grid fades into its average color in the distance instead of flickering.
 * Method: Ben Golus, "The Best Darn Grid Shader (Yet)", 2023.
 */
function gridCoverage(spacing: number, width: number): Node<'float'> {
  const cell = positionWorld.xz.div(spacing);
  const dx = dFdx(cell);
  const dy = dFdy(cell);
  const pixel = vec2(vec2(dx.x, dy.x).length(), vec2(dx.y, dy.y).length());

  const share = float(width / spacing);
  const drawn = pixel.clamp(share, 0.5);
  const blur = pixel.mul(1.5);
  const distance = cell.fract().mul(2).sub(1).abs().oneMinus(); // 0 on a line, 1 halfway between lines
  const line = distance.smoothstep(drawn.sub(blur), drawn.add(blur)).oneMinus().mul(share.div(drawn));
  const covered = mix(line, vec2(share), pixel.mul(2).sub(1).saturate());
  return mix(covered.x, float(1), covered.y);
}

export function createGround(): Mesh {
  const material = new MeshBasicNodeMaterial();
  const lines = config.grid.map(({ spacing, width }) => gridCoverage(spacing, width));
  const coverage = lines.reduce((sum, line) => sum.max(line));
  material.colorNode = mix(color(config.ground), color(config.gridLine), coverage);

  // Split into cells because GPUs interpolate positions across a 200 km triangle with an error of meters.
  const { groundSize: size, groundCell } = config;
  const geometry = new PlaneGeometry(size, size, size / groundCell, size / groundCell).rotateX(-Math.PI / 2);
  const ground = new Mesh(geometry, material);
  ground.name = 'ground';
  return ground;
}
