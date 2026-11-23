// Copyright 2026 The WebSLM Authors
// SPDX-License-Identifier: Apache-2.0
// Select short, relevant passages locally. These are the passages sent to the model,
// not a claim that the model's answer is correct or that every sentence is sourced.

const STOP = new Set('a an and are as at be by can do does for from how i in is it me my of on or our please that the their there this to was what when where which who why will with you your'.split(' '));
export const searchTerms = (query = '') => [...new Set((query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOP.has(w)))];

function chunks(text, page = null) {
  const out = [];
  const clean = text.replace(/\r\n?/g, '\n').trim();
  if (!clean) return out;
  // Small overlapping windows keep nearby context without sending the whole file.
  const size = 850; const step = 740;
  for (let start = 0; start < clean.length; start += step) {
    const end = Math.min(clean.length, start + size);
    const excerpt = clean.slice(start, end).trim();
    if (excerpt) out.push({ excerpt, page, position: start });
    if (end === clean.length) break;
  }
  return out;
}

export function selectDocumentSources(files, query, budget) {
  const terms = searchTerms(query);
  const perFile = Math.max(100, Math.floor(budget / Math.max(1, files.length)));
  let nextId = 1;
  const prepared = files.map((file) => {
    const candidates = file.pageTexts
      ? file.pageTexts.flatMap((text, i) => chunks(text, i + 1))
      : chunks(file.text);
    const scored = candidates.map((c, ordinal) => ({ ...c, ordinal, score: terms.reduce((n, term) => n + (c.excerpt.toLowerCase().includes(term) ? 1 : 0), 0) }));
    const hasMatch = scored.some((c) => c.score > 0);
    scored.sort((a, b) => hasMatch ? b.score - a.score || a.ordinal - b.ordinal :
      Math.min(Math.abs(a.ordinal), Math.abs(a.ordinal - (candidates.length - 1) / 2), Math.abs(a.ordinal - candidates.length + 1))
      - Math.min(Math.abs(b.ordinal), Math.abs(b.ordinal - (candidates.length - 1) / 2), Math.abs(b.ordinal - candidates.length + 1)) || a.ordinal - b.ordinal);
    const chosen = [];
    const chosenOrdinals = [];
    let usedLength = 0;
    for (const c of scored) {
      if (chosenOrdinals.some((index) => Math.abs(index - c.ordinal) <= 1)) continue;
      const label = c.page ? `${file.name}, page ${c.page}` : `${file.name}, passage ${chosen.length + 1}`;
      const cost = c.excerpt.length + label.length + 24;
      if (chosen.length && usedLength + cost > perFile) continue;
      if (chosen.length >= 5) break;
      const remaining = perFile - usedLength - label.length - 24;
      if (remaining < 100 && chosen.length) break;
      const excerpt = c.excerpt.slice(0, Math.max(100, remaining));
      const id = `S${nextId++}`;
      chosen.push({ id, name: file.name, page: c.page, label, excerpt });
      chosenOrdinals.push(c.ordinal);
      usedLength += excerpt.length + label.length + 24;
      if (usedLength >= perFile) break;
    }
    chosen.sort((a, b) => (a.page || 0) - (b.page || 0));
    return {
      name: file.name, size: file.size, truncated: file.text.length > usedLength,
      sources: chosen,
      used: chosen.map((s) => `[${s.id}] ${s.label}\n${s.excerpt}`).join('\n\n'),
    };
  });
  return { files: prepared, sources: prepared.flatMap((file) => file.sources) };
}
