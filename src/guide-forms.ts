// Reviewed Intel Guide spellings mapped to uops.info's explicit operand shapes.
// Only the exact XED candidate may use these aliases. Mask/zero, broadcast and
// rounding are checked separately because XED often shares an iform across them.
const aliases = new Map<string, string[]>();
function add(mnemonics: string, guide: string, machine: string) {
  for (const mnemonic of mnemonics.split(' ')) {
    aliases.set(mnemonic + ' ' + guide, machine.split(' '));
  }
}

for (const [vec, memory] of [['XMM', 'M128'], ['YMM', 'M256'], ['ZMM', 'M512']]) {
  add('VPMOVM2B VPMOVM2W VPMOVM2D VPMOVM2Q VPBROADCASTMB2Q VPBROADCASTMW2D', vec, vec + ' K');
  add('VPBROADCASTB', vec + ' R8', vec + ' R32');
  add('VPBROADCASTW', vec + ' R16', vec + ' R32');
  add('VPXORD VPXORQ VPORD VPORQ VAESENC VAESDEC VAESENCLAST VAESDECLAST', vec + ' ' + vec, [vec, vec, vec].join(' '));
  // Guide uses the element size (or m64) for some packed memory forms.
  if (vec !== 'ZMM') {
    add('VMOVAPD VMOVUPD VMOVUPS VMOVDQA32 VMOVDQA64 VMOVDQU32 VMOVDQU64 VPEXPANDD VPEXPANDQ', vec + ' M64', vec + ' ' + memory);
  }
}

add('VPEXPANDD', 'ZMM M32', 'ZMM M512');
add('VPEXPANDQ', 'ZMM M64', 'ZMM M512');
add('VPCOMPRESSD', 'M32 ZMM', 'M512 ZMM');
add('VPCOMPRESSQ', 'M64 ZMM', 'M512 ZMM');
add('VPMOVDB', 'M64 XMM', 'M32 XMM');
add('VMOVSH', 'XMM M64', 'XMM M16');
add('VMOVW', 'XMM R16', 'XMM R32');
add('VMOVW', 'R16 XMM', 'R32 XMM');
add('VGATHERDPD VPGATHERDQ', 'ZMM M512', 'ZMM VSIB_YMM');
add('VSCATTERDPD VPSCATTERDQ', 'M512 ZMM', 'VSIB_YMM ZMM');

// Cache-line, save-area and key-handle operands are sized differently in the two catalogs.
add('CLFLUSH CLFLUSHOPT CLWB PREFETCHIT0 PREFETCHIT1 PREFETCHNTA PREFETCHT0 PREFETCHT1 PREFETCHT2', 'M8', 'M512');
add('FXSAVE FXSAVE64 FXRSTOR FXRSTOR64', 'M512', 'M4096');
add('XSAVE XSAVE64 XSAVEC XSAVEC64 XSAVEOPT XSAVEOPT64 XSAVES XSAVES64 XRSTOR XRSTOR64 XRSTORS XRSTORS64', 'M8', 'M4608');
add('AESDEC128KL AESENC128KL', 'XMM M32', 'XMM M384');
add('AESDEC256KL AESENC256KL', 'XMM M32', 'XMM M512');
add('AESDECWIDE128KL AESENCWIDE128KL', 'M32', 'M384');
add('AESDECWIDE256KL AESENCWIDE256KL', 'M32', 'M512');

add('ENQCMD ENQCMDS', 'R16/R32/R64 M512', 'R? M512');
add('UMONITOR', 'R16/R32/R64', 'R?');
add('MOVDIR64B', 'R64 M512', 'R? M512');
// XED RELBRz admits multiple displacement sizes. Retain all addressing forms.
add('XBEGIN', 'R32', 'RELBR');
add('BNDSTX', 'MIB BND', 'M192 BND0');
add('BNDMK BNDCU BNDCN', 'BND M32', 'BND0 AGEN');
add('BNDCL BNDCU BNDCN', 'BND M64', 'BND0 AGEN');
add('URDMSR UWRMSR', 'R64 R64', 'R64 R64'); // Guide omits the comma.

export function exactGuideOperands(name: string, mnemonic: string, ops: string[]): string[] | undefined {
  if (/^VPCMPU?[BWDQ]$/.test(mnemonic) && /_cmp(eq|neq|lt|le|gt|ge)_/.test(name)
      && ops.length === 3 && ops[0] === 'K') {
    return [...ops, 'I8']; // The predicate in the intrinsic name supplies the immediate.
  }
  return aliases.get(mnemonic + ' ' + ops.join(' '));
}

// The Guide has no XED for these intrinsics. A conversion only reads/writes
// the low half of the named ZMM operand, as specified in its operation.
const lowHalfConversions: Record<string, string> = {
  cvtpslo_pd: 'VCVTPS2PD', cvtepi32lo_pd: 'VCVTDQ2PD',
  cvtepu32lo_pd: 'VCVTUDQ2PD', cvtpd_pslo: 'VCVTPD2PS',
};
export function inferredGuideOperands(name: string, mnemonic: string, ops: string[]): string[] | undefined {
  if (name === '_mm_prefetch' && mnemonic === 'PREFETCHW' && ops.join() === 'M8') return ['M512'];
  const conversion = name.match(/^_mm512_(?:mask_)?(cvt\w+)$/);
  if (conversion && lowHalfConversions[conversion[1]] === mnemonic && ops.join() === 'ZMM,ZMM') {
    return mnemonic === 'VCVTPD2PS' ? ['YMM', 'ZMM'] : ['ZMM', 'YMM'];
  }
}
