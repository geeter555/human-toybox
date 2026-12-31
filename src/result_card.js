// Backward-compatible wrapper forwarding to the v20.19 3-Template Result Share Collage Engine
import { renderResultCollage, triggerCollageDownload } from './result_collage.js';

export async function generateAndDownloadResultCard(summary, template = 'news') {
  const res = await renderResultCollage(summary, template, 0);
  if (!res?.blob) return false;
  return triggerCollageDownload(res.blob, res.template, summary?.stageMode || 'ohajiki');
}
