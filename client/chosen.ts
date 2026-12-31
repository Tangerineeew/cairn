import { t } from './i18n';
import manifest from '../trek-plugin.json';

// How much higher than wide a card is.
export const RATIO = 1.42;

type Area = { x: number; y: number; w: number };
// While a comparison shows what was chosen: all cards as usual, then the chosen one held up, then all others gone to their side.
export type Phase = 'plain' | 'lift' | 'part';

// How the overview is divided once something is chosen: the chosen ones stand out as a stack, beside the others. They have two and
// three fifths; where that leaves no room for two of the others, one is above the other. `room` is how much of the window is left below,
// `least` how narrow a card may be, `about` how high what only the large cards say is, `foot` the room for the buttons that turn them.
type Room = {
  phone: boolean;
  room: number;
  least: number;
  gap: number;
  wide: number;
  chosen: number;
  rest: number;
  about: number;
  foot: number;
};
export function divide(area: Area, { phone, room, least, gap, wide, chosen, rest, about, foot }: Room) {
  const { x, y, w } = area;
  const beside = !phone && w * 0.6 - gap / 2 >= 2 * least + gap;
  const share = beside ? w * 0.4 - gap / 2 : w;
  const several = chosen > 1;
  // What shows of the ones behind, on either side.
  const edge = several ? (phone ? 20 : 36 + wide * 20) : 0;
  const under = several ? foot : 0;
  // Without others it needs no side, and lies in the middle.
  const width = (rest ? share : Math.min(w, 460 + 2 * edge)) - 2 * edge;
  // As high as the window where that leaves the picture enough of it.
  const tall = Math.max(width * 0.9, Math.min(width * RATIO, room - about - under));
  const h = about + (beside || (!rest && !phone) ? tall : Math.min(width * 0.8, 420));
  return {
    edge,
    lead: { x: x + (rest ? edge : (w - width) / 2), y, w: width, h },
    rest: beside ? { x: x + share + gap, y, w: w - share - gap } : { x, y: y + h + under + gap, w: share },
  };
}

export const chosenText = () => t('恭喜，这个{app}已经完成了！', 'Congratulations, this {app} is complete!', { app: manifest.name });
