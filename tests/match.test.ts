import { describe, expect, it } from 'vitest';
import { byName, intrinsics, variants, variantUrl, tableUrl, selectedArchitectures } from '../src/data';
import { matchInstruction } from '../src/match';
import type { Intrinsic } from '../src/types';

const descriptor = (name: string) => byName.get(name)![0];
const match = (name: string) => { const i = descriptor(name); return matchInstruction(i, i.instructions[0]); };
describe('AVX-512 mask-register instructions', () => {
  const maskIntrinsics = intrinsics.filter(i => i.instructions.some(ins => ins.mnemonic.startsWith('K')));
  it.each(maskIntrinsics.map(i => [i.name, i] as const))('%s selects its VEX form with exact XED identity', (_name, intrinsic) => {
    for (const instruction of intrinsic.instructions) {
      const result = matchInstruction(intrinsic, instruction);
      expect(result.confidence).toBe('confirmed');
      expect(result.best).toHaveLength(1);
      expect(result.best[0].variant).toMatchObject({ iform: instruction.xed, encoding: 'VEX', mask: false, zero: false });
    }
  });
  it.each([
    ['_cvtu32_mask8', 'KMOVB_K_R32'], ['_cvtmask8_u32', 'KMOVB_R32_K'],
    ['_load_mask8', 'KMOVB_K_M8'], ['_store_mask8', 'KMOVB_M8_K'],
    ['_cvtu32_mask16', 'KMOVW_K_R32'], ['_cvtu32_mask32', 'KMOVD_K_R32'],
    ['_cvtu64_mask64', 'KMOVQ_K_R64'], ['_ktest_mask8_u8', 'KTESTB_K_K'],
  ])('%s retains the operand direction and encoding without a snapshot XED', (name, id) => {
    const intrinsic = descriptor(name);
    const result = matchInstruction(intrinsic, { ...intrinsic.instructions[0], xed: '' });
    expect(result.confidence).toBe('inferred');
    expect(result.best.map(c => c.variant.id)).toEqual([id]);
  });
  it('keeps APX KMOV and conflicting register widths distinct', () => {
    const intrinsic = descriptor('_cvtu32_mask8');
    const instruction = intrinsic.instructions[0];
    const result = match('_cvtu32_mask8');
    expect(variantUrl(result.best[0].variant, 'TGL')).toBe('https://uops.info/html-instr/KMOVB_K_R32.html#TGL');
    expect(result.related.some(v => v.id === 'KMOVB_EVEX_K_R32')).toBe(true);
    expect(matchInstruction(intrinsic, { ...instruction, form: 'k, r64' }).best).toHaveLength(0);
    const apx = matchInstruction({ ...intrinsic, cpuid: ['APX_F'] }, { ...instruction, xed: instruction.xed.replace('_AVX512', '_APX') });
    expect(apx.confidence).toBe('confirmed');
    expect(apx.best.map(c => c.variant.id)).toEqual(['KMOVB_EVEX_K_R32']);
  });
});

describe('semantic matching', () => {
  it.each([
    ['_mm_add_ps', 'ADDPS (XMM, XMM)'],
    ['_mm_load_sd', 'MOVSD_XMM (XMM, M64)'],
    ['_mm_store_sd', 'MOVSD_XMM (M64, XMM)'],
    ['_mm_move_sd', 'MOVSD_XMM_0F10 (XMM, XMM)'],
    ['_mm_cmpeq_sd', 'CMPSD_XMM (XMM, XMM, I8)'],
    ['_mm256_add_ps', 'VADDPS (YMM, YMM, YMM)'],
    ['_mm512_cvtepi64_pd', 'VCVTQQ2PD (ZMM, ZMM)'],
    ['_mm512_mask_cvtepi64_pd', 'VCVTQQ2PD (ZMM, K, ZMM)'],
    ['_mm512_maskz_cvtepi64_pd', 'VCVTQQ2PD_Z (ZMM, K, ZMM)'],
    ['_mm256_cvtepi32_pd', 'VCVTDQ2PD (YMM, XMM)'],
    ['_mm512_i64gather_pd', 'VGATHERQPD (ZMM, K, VSIB_ZMM)'],
    ['_mm512_mask_i64gather_pd', 'VGATHERQPD (ZMM, K, VSIB_ZMM)'],
    ['_mm256_zeroupper', 'VZEROUPPER'],
    ['_mm256_mask_i64gather_pd', 'VGATHERQPD (YMM, VSIB_YMM, YMM)'],
    ['_mm512_i64gather_epi64', 'VPGATHERQQ (ZMM, K, VSIB_ZMM)'],
    ['_mm512_shrdi_epi64', 'VPSHRDQ (ZMM, ZMM, ZMM, I8)'],
    ['_mm512_mask_shrdi_epi64', 'VPSHRDQ (ZMM, K, ZMM, ZMM, I8)'],
    ['_mm512_maskz_shrdi_epi64', 'VPSHRDQ_Z (ZMM, K, ZMM, ZMM, I8)'],
    ['_mm256_shrdi_epi64', 'VPSHRDQ (YMM, YMM, YMM, I8)'],
    ['_mm256_mask_shrdi_epi64', 'VPSHRDQ (YMM, K, YMM, YMM, I8)'],
    ['_mm256_maskz_shrdi_epi64', 'VPSHRDQ_Z (YMM, K, YMM, YMM, I8)'],
    ['_mm_shrdi_epi64', 'VPSHRDQ (XMM, XMM, XMM, I8)'],
    ['_mm_mask_shrdi_epi64', 'VPSHRDQ (XMM, K, XMM, XMM, I8)'],
    ['_mm_maskz_shrdi_epi64', 'VPSHRDQ_Z (XMM, K, XMM, XMM, I8)'],
  ])('%s selects %s', (name, expected) => {
    const result = match(name);
    expect(result.confidence).toBe('confirmed');
    expect(result.best.map(c => c.variant.name)).toEqual([expected]);
  });
  it('retains memory/broadcast as alternatives, not primary measurements', () => {
    const result = match('_mm512_cvtepi64_pd');
    expect(result.related.some(v => v.name === 'VCVTQQ2PD (ZMM, M64_1to8)')).toBe(true);
    expect(result.best.every(c => !c.variant.broadcast && !c.variant.operands.some(o => o.startsWith('M')))).toBe(true);
    expect(result.related.every(v => !v.name.includes('XMM') && !v.name.includes('YMM'))).toBe(true);
  });
  it('keeps scalar SSE2 aliases separate from string instructions and VEX encodings', () => {
    const load = match('_mm_load_sd');
    expect(variantUrl(load.best[0].variant, 'TGL')).toBe('https://uops.info/html-instr/MOVSD_XMM_XMM_M64.html#TGL');
    expect(load.best[0].variant.iform).toBe(descriptor('_mm_load_sd').instructions[0].xed);
    expect([...load.best.map(c => c.variant), ...load.related].every(v => v.mnemonic === 'MOVSD_XMM' && v.encoding === 'legacy')).toBe(true);
    for (const mnemonic of ['MOVSD', 'CMPSD']) {
      const scalar = descriptor(mnemonic === 'MOVSD' ? '_mm_load_sd' : '_mm_cmpeq_sd');
      const string = matchInstruction(scalar, { mnemonic, form: '', xed: mnemonic });
      expect(string.confidence).toBe('confirmed');
      expect(string.best.map(c => c.variant.id)).toEqual([mnemonic]);
      expect(string.related).toHaveLength(0);
      expect(matchInstruction(scalar, { ...scalar.instructions[0], xed: '' }).confidence).toBe('inferred');
      expect(matchInstruction(scalar, { ...scalar.instructions[0], form: scalar.instructions[0].form.replace('xmm', 'ymm') }).best).toHaveLength(0);
    }
  });
  it('links recovered shifts to the official page and keeps memory forms as alternatives', () => {
    const result = match('_mm512_shrdi_epi64');
    expect(variantUrl(result.best[0].variant, 'TGL')).toBe('https://uops.info/html-instr/VPSHRDQ_ZMM_ZMM_ZMM_I8.html#TGL');
    expect(result.related.some(v => v.name === 'VPSHRDQ (ZMM, ZMM, M64_1to8, I8)')).toBe(true);
    expect(result.related.every(v => !v.name.includes('XMM') && !v.name.includes('YMM'))).toBe(true);
  });
  it('does not silently select rounding without an argument value', () => {
    const result = match('_mm512_cvt_roundepi64_pd');
    expect(result.confidence).toBe('ambiguous');
    expect(new Set(result.best.map(c => c.variant.rounding))).toEqual(new Set([true, false]));
  });
  it('rejects conflicting operand widths despite an identical XED identifier', () => {
    const i = descriptor('_mm512_cvtepi64_pd');
    const result = matchInstruction(i, { ...i.instructions[0], form: 'zmm, xmm' });
    expect(result.best).toHaveLength(0);
  });
  it('falls back conservatively when XED is unknown', () => {
    const i = descriptor('_mm_add_ps');
    const result = matchInstruction(i, { ...i.instructions[0], xed: 'UNKNOWN' });
    expect(result.confidence).toBe('inferred');
    expect(result.best[0].variant.mnemonic).toBe('ADDPS');
  });
  it('does not treat missing instructions as matching a similar mnemonic', () => {
    const i: Intrinsic = { ...descriptor('_mm_add_ps'), instructions: [] };
    expect(matchInstruction(i, { mnemonic: 'NOT_ADDPS', form: 'xmm, xmm', xed: '' }).confidence).toBe('none');
  });
  it('retains sequences and alternative FMA instructions', () => {
    expect(descriptor('_mm512_reduce_add_pd').sequence).toBe(true);
    expect(descriptor('_mm256_fmadd_pd').instructions).toHaveLength(3);
  });
  it('uses an official URL and enables table filters with their actual checkbox names', () => {
    expect(variantUrl(variants.find(v => v.name === 'VCVTQQ2PD (ZMM, ZMM)')!, 'TGL')).toBe('https://uops.info/html-instr/VCVTQQ2PD_ZMM_ZMM.html#TGL');
    const url = new URL(tableUrl('VADDPS', 'ADL-P'));
    expect(url.searchParams.get('cb_ADLP')).toBe('on');
    expect(url.searchParams.get('cb_avx512')).toBe('on');
    expect(url.searchParams.get('cb_measurements')).toBe('on');
  });
});


describe('architecture selections', () => {
  it('migrates old settings, deduplicates lists, and preserves an intentionally empty selection', () => {
    expect(selectedArchitectures({ arch: 'ICL' })).toEqual(['ICL']);
    expect(selectedArchitectures({ arches: ['TGL', 'ICL', 'TGL', 'invalid', 42], arch: 'SKX' })).toEqual(['TGL', 'ICL']);
    expect(selectedArchitectures({ arches: [], arch: 'TGL' })).toEqual([]);
    expect(selectedArchitectures({ arch: 'invalid' })).toEqual(['TGL']);
    expect(selectedArchitectures({ arches: 'ICL' })).toEqual(['TGL']);
  });
  it('enables all selected architectures in the table search without choosing a primary', () => {
    const url = new URL(tableUrl('VCVTQQ2PD', ['TGL', 'ADL-P']));
    expect(url.searchParams.get('cb_TGL')).toBe('on');
    expect(url.searchParams.get('cb_ADLP')).toBe('on');
    expect(url.searchParams.has('cb_ICL')).toBe(false);
    expect(new URL(tableUrl('VCVTQQ2PD', [])).searchParams.has('cb_TGL')).toBe(false);
  });
});

describe('audited Guide operand spellings', () => {
  it.each([
    ['_mm256_cmpeq_epi8_mask', 'VPCMPB_K_YMM_YMM_I8'],
    ['_mm256_mask_cmpeq_epi8_mask', 'VPCMPB_K_K_YMM_YMM_I8'],
    ['_mm256_movm_epi8', 'VPMOVM2B_YMM_K'],
    ['_mm256_mask_set1_epi8', 'VPBROADCASTB_YMM_K_R32'],
    ['_mm256_maskz_expandloadu_epi32', 'VPEXPANDD_Z_YMM_K_M256'],
    ['_mm256_aesenc_epi128', 'VAESENC_YMM_YMM_YMM'],
    ['_mm_store_ph', 'MOVAPS_M128_XMM'],
    ['_mm512_i32logather_pd', 'VGATHERDPD_ZMM_K_VSIB_YMM'],
    ['_mm512_mask_compressstoreu_epi32', 'VPCOMPRESSD_M512_K_ZMM'],
    ['_fxsave', 'FXSAVE_M4096'],
    ['_umonitor', 'UMONITOR_R'],
    ['_urdmsr', 'URDMSR_R64_R64'],
  ])('%s confirms the explicit machine operands', (name, id) => {
    const result = match(name);
    expect(result.confidence).toBe('confirmed');
    expect(result.best.map(c => c.variant.id)).toEqual([id]);
  });

  it.each([
    ['_xsaves64', 'XSAVES64_M4608'], ['_senduipi', 'SENDUIPI_R64'],
    ['_mm512_mask_cvtpd_pslo', 'VCVTPD2PS_YMM_K_ZMM'],
    ['_mm512_cvtpslo_pd', 'VCVTPS2PD_ZMM_YMM'],
  ])('%s labels source discrepancies and low-half conversions as inferred', (name, id) => {
    const result = match(name);
    expect(result.confidence).toBe('inferred');
    expect(result.best.map(c => c.variant.id)).toEqual([id]);
  });

  it('preserves ambiguity when XED does not specify a displacement or addressing mode', () => {
    for (const name of ['_xbegin', '_bnd_set_ptr_bounds']) {
      const result = match(name);
      expect(result.confidence).toBe('ambiguous');
      expect(result.best.length).toBeGreaterThan(1);
      expect(result.best.every(c => c.variant.iform === result.instruction.xed)).toBe(true);
    }
  });

  it('requires matching XED and compatible widths for shorthand comparisons', () => {
    const i = descriptor('_mm256_cmpeq_epi8_mask');
    const ins = i.instructions[0];
    expect(matchInstruction(i, { ...ins, xed: '' }).best).toEqual([]);
    expect(matchInstruction(i, { ...ins, form: 'k, ymm, xmm' }).best).toEqual([]);
    expect(matchInstruction({ ...i, name: '_mm256_cmp_epi8_mask' }, ins).best).toEqual([]);
  });

  it('keeps unavailable instruction forms unmatched', () => {
    for (const name of ['_invpcid', '_rdpid_u32', '_enclv_u32', '_mm512_log2_ps', '_mm512_mask_log2_ps']) {
      expect(match(name).best).toEqual([]);
    }
  });
});
