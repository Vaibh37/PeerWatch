/** Identify the active nominated candidate pair, never just a gathered relay candidate. */
export function getSelectedIcePath(report: RTCStatsReport): 'direct' | 'relay' | null {
  let selectedId: string | undefined;
  let fallbackId: string | undefined;
  report.forEach(stat => {
    if (stat.type === 'transport' && typeof stat.selectedCandidatePairId === 'string')
      selectedId = stat.selectedCandidatePairId;
    if (stat.type === 'candidate-pair' && stat.state === 'succeeded' &&
        (stat.selected === true || stat.nominated === true)) fallbackId = stat.id;
  });
  const id = selectedId ?? fallbackId;
  if (!id) return null;
  const pair = report.get(id);
  if (!pair || pair.state !== 'succeeded') return null;
  const local = report.get(pair.localCandidateId);
  const remote = report.get(pair.remoteCandidateId);
  if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') return 'relay';
  if (local?.candidateType && remote?.candidateType) return 'direct';
  return null;
}
