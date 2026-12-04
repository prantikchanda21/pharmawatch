import { describe, it, expect } from 'vitest';
import { chooseLabel, matchLabel } from '../lib/labels';

const cipro = {
  set_id: '888dc7f9-ad9c-4c00-8d50-8ddfc2b3f8c0',
  openfda: { generic_name: ['CIPROFLOXACIN'], brand_name: ['CIPRO'] },
  boxed_warning: [
    'WARNING: SERIOUS ADVERSE REACTIONS INCLUDING TENDINITIS, TENDON RUPTURE, PERIPHERAL NEUROPATHY, CENTRAL NERVOUS SYSTEM EFFECTS AND EXACERBATION OF MYASTHENIA GRAVIS',
  ],
  adverse_reactions: [
    'The most common adverse reactions (≥1%) were nausea, diarrhea, liver function tests abnormal, vomiting, and rash.',
  ],
  do_not_use: ['Do not use if you have a headache'],
};
const combo = {
  set_id: 'x',
  openfda: { generic_name: ['CIPROFLOXACIN AND DEXAMETHASONE'] },
  adverse_reactions: ['ear pruritus '.repeat(400)],
};
const terms = [
  { id: 'tendon rupture', aliases: ['tendon rupture', 'ruptured tendon'] },
  { id: 'nausea', aliases: ['nausea', 'nauseous'] },
  { id: 'diarrhoea', aliases: ['diarrhoea', 'diarrhea', 'loose stools'] },
  { id: 'vomiting', aliases: ['vomiting'] },
  { id: 'rash', aliases: ['rash', 'skin rash'] },
  { id: 'headache', aliases: ['headache'] },
  { id: 'pruritus', aliases: ['pruritus'] },
];

describe('live FDA label matching', () => {
  it('prefers the single-ingredient label over a longer combination label', () => {
    expect(chooseLabel([combo, cipro] as never, 'ciprofloxacin')?.set_id).toBe(cipro.set_id);
  });
  it('finds boxed-warning and adverse-reaction terms, US spellings included', () => {
    const hits = matchLabel(cipro as never, terms);
    expect([...hits.keys()].sort()).toEqual(['diarrhoea', 'nausea', 'rash', 'tendon rupture', 'vomiting']);
    expect(hits.get('tendon rupture')).toBe('boxed_warning');
  });
  it('ignores contraindication sections', () => {
    expect(matchLabel(cipro as never, terms).has('headache')).toBe(false);
  });
});
