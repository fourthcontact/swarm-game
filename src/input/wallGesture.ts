/**
 * Which drag draws a wall (#534). Left button only: K or the Wall button arms
 * drawing, and the next left drag (one finger on touch) draws. Unarmed, a
 * drag is always a box select, so a box over your Shields never starts a
 * wall by accident; a drag already boxing stays a box. The right button
 * never draws: its drag and hold keep their move and flag-wheel jobs.
 */
export function drawsWall(armed: boolean, boxing: boolean, type: string, button: number, touches: number): boolean {
  if (!armed || boxing) return false;
  return type === 'touch' ? touches === 1 : button === 0;
}
