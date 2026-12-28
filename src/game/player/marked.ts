import type { Vec2 } from '../../atmosphere/types';
import { player as config } from '../../config/player';
import type { Moment } from '../../config/moments';
import type { CameraPose } from '../../render/coordinates';

const degree = Math.PI / 180;

/** Where the camera of a moment stands and looks. */
export const poseOf = ({ position, heading, pitch }: Moment): CameraPose => ({ position, heading: heading * degree, pitch: pitch * degree });

/** The same view after the storm has gone from one place to another: just as far from it, and at the same height. */
export function goAlong(pose: CameraPose, [east, north]: Vec2, [newEast, newNorth]: Vec2): CameraPose {
  const [x, y, up] = pose.position;
  return { ...pose, position: [x + newEast - east, y + newNorth - north, up] };
}

/** Whether the view is still that of the moment: the storm may play on for a while, but nobody has flown away or turned around. */
export function isStillThere(moment: Moment, now: { readonly storm: number; readonly pose: CameraPose }): boolean {
  const { storm, distance, angle } = config.sameMoment;
  const { position, heading, pitch } = poseOf(moment);
  const moved = Math.hypot(...position.map((value, i) => value - (now.pose.position[i] ?? NaN)));
  const turned = Math.abs(Math.atan2(Math.sin(now.pose.heading - heading), Math.cos(now.pose.heading - heading)));
  return now.storm >= moment.storm - 1 && now.storm <= moment.storm + storm
    && moved <= distance && turned <= angle * degree && Math.abs(now.pose.pitch - pitch) <= angle * degree;
}
