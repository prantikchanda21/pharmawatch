import { describe, it, expect } from 'vitest';
import { extract } from '../lib/normalize';
import { rankBrands } from '../lib/brand';

describe('reporter-entered symptoms', () => {
  it('extracts distinct Hindi and English concepts', () => {
    expect(
      extract('chakkar aana aur ulti and red rashes').map((s) => s.pt),
    ).toEqual(['dizziness', 'vomiting', 'rash']);
  });
  it('respects adjacent negation and the longest specific phrase', () => {
    expect(extract('no fever but pet dard').map((s) => s.pt)).toEqual([
      'abdominal pain',
    ]);
    expect(extract('चक्कर नहीं और उल्टी').map((s) => s.pt)).toEqual(['vomiting']);
  });
  it('suggests a non-exact match for spelling errors', () => {
    const [hit] = extract('dizzines');
    expect(hit.pt).toBe('dizziness');
    expect(hit.confidence).toBeLessThan(1);
  });
});
describe('country and formulation selection', () => {
  const rows = [
    {
      brand: 'Combiflam',
      generics: ['ibuprofen', 'paracetamol'],
      country: 'IN',
    },
    { brand: 'Dolo 650', generics: ['paracetamol'], country: 'IN' },
    { brand: 'Crocin 650', generics: ['paracetamol'], country: 'IN' },
    { brand: 'Dolo 650', generics: ['different ingredient'], country: 'XX' },
  ];
  it('handles compact names, misspellings and combinations', () => {
    expect(rankBrands('dolo650', 'IN', rows)[0].generics).toEqual([
      'paracetamol',
    ]);
    expect(rankBrands('crosin', 'IN', rows)[0].brand).toBe('Crocin 650');
    expect(rankBrands('combiflam', 'IN', rows)[0].generics.length).toBe(2);
    expect(rankBrands('dolo650', 'XX', rows)[0].generics).toEqual([
      'different ingredient',
    ]);
  });
});
