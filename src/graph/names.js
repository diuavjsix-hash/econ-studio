// The name of a shape is written beside it on the sheet. A shape nobody has named keeps an
// automatic name for the shape list and the JSON, and shows nothing.
import { CURVE_FAMILIES } from '../models/curve-families.js';

const FAMILY_LABELS = Object.values(CURVE_FAMILIES).map(family => family.metadata.label);
const AUTO_LABELS = ['직선', '반직선', '선분', '통과 직선', '곡선', '자유 곡선', ...FAMILY_LABELS, '수직합', '수평합', '점', '자', '묶음'];
const AUTO = new RegExp(`^(?:${AUTO_LABELS.map(label => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}) \\d{2,}′*(?: \\d+)?$`);

/** An automatic name: a kind and a number of at least two digits. */
export const autoName = (label, index) => `${label} ${String(index).padStart(2, '0')}`;
/** Whether a name was given by the app, also on a copy ("점 01′", "점 01′ 2"). */
export const isAutoName = name => AUTO.test(name ?? '');
/** What the sheet shows for a name: nothing until somebody has chosen one. */
export const shownName = name => isAutoName(name) ? '' : name ?? '';

const KIND = { line: '직선', sketch: '자유 곡선', point: '점', ruler: '자', group: '묶음' };
/** The automatic name a shape goes back to when its name is erased. */
export function autoNameOf(object) {
  const label = object.type === 'curve' ? CURVE_FAMILIES[object.family]?.metadata.label ?? '곡선'
    : object.type === 'sum' ? (object.direction === 'horizontal' ? '수평합' : '수직합') : KIND[object.type];
  return label ? autoName(label, Number(/-(\d+)$/.exec(object.id)?.[1] ?? 1)) : '';
}
