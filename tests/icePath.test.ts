import { describe, expect, it } from 'vitest';
import { getSelectedIcePath } from '../src/lib/icePath';

const report = (...stats: Array<Record<string, unknown> & { id: string }>) =>
  new Map(stats.map(stat => [stat.id, stat])) as unknown as RTCStatsReport;
const transport = { id: 't', type: 'transport', selectedCandidatePairId: 'p' };
const pair = { id: 'p', type: 'candidate-pair', state: 'succeeded', localCandidateId: 'l', remoteCandidateId: 'r' };
describe('selected ICE path diagnostics', () => {
  it('reports relay only when the selected candidate pair uses TURN', () => {
    expect(getSelectedIcePath(report(transport, pair, { id:'l', candidateType:'relay' }, { id:'r', candidateType:'srflx' }))).toBe('relay');
  });
  it('does not confuse a gathered relay candidate with direct selected connectivity', () => {
    expect(getSelectedIcePath(report(transport, pair, { id:'l', candidateType:'host' }, { id:'r', candidateType:'srflx' }, { id:'unused', candidateType:'relay' }))).toBe('direct');
  });
  it('returns unknown before an active pair exists', () => {
    expect(getSelectedIcePath(report(transport))).toBe(null);
  });
});
