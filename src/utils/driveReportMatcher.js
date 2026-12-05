import { normalizeSenderName } from '../services/drivePhotosService.js';

function stripTrailingKmlIndex(value) {
  return String(value ?? '').replace(/(?:\s*\(\d+\))+\s*$/g, '');
}

function stripQuotedNicknames(value) {
  return value
    .replace(/["“][^"”]*["”]/g, ' ')
    .replace(/(^|[\s(])['‘][^'’,]+['’](?=$|[\s),.;])/g, '$1 ');
}

export function tokenizeLooseName(rawName) {
  const cleaned = stripQuotedNicknames(stripTrailingKmlIndex(rawName))
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return cleaned ? cleaned.split(/\s+/) : [];
}

export function getLooseNameKey(rawName) {
  const words = tokenizeLooseName(rawName);
  if (words.length < 2) return '';
  return [...words].sort().join(' ');
}

function formatLooseMatchLabel(reportWords, senderWords) {
  return reportWords.join(' ') !== senderWords.join(' ')
    ? 'Same name, different order'
    : 'Same name (normalized)';
}

/**
 * Matches Drive senders to report planter strings using strict ranked fallback
 * per report planter (exact -> loose-key -> comma-separated multi-word parts).
 * Never merges distinct senders; preserves sender identity and provenance.
 */
export function matchDriveReportSenders(senders = [], planters = []) {
  if (!senders.length || !planters.length) return [];

  const exactIndex = new Map();
  const looseIndex = new Map();
  const senderOrder = new Map();

  for (let i = 0; i < senders.length; i += 1) {
    const sender = senders[i];
    senderOrder.set(sender, i);

    const exactKey = sender.normalizedName || normalizeSenderName(sender.senderName);
    if (exactKey) {
      let bucket = exactIndex.get(exactKey);
      if (!bucket) {
        bucket = [];
        exactIndex.set(exactKey, bucket);
      }
      bucket.push(sender);
    }

    const senderWords = tokenizeLooseName(sender.senderName || sender.normalizedName);
    if (senderWords.length >= 2) {
      const looseKey = [...senderWords].sort().join(' ');
      let bucket = looseIndex.get(looseKey);
      if (!bucket) {
        bucket = [];
        looseIndex.set(looseKey, bucket);
      }
      bucket.push({ sender, words: senderWords });
    }
  }

  const matchedBySender = new Map();
  const recordMatch = (sender, info) => {
    const existing = matchedBySender.get(sender);
    if (!existing || info.rank < existing.rank) {
      matchedBySender.set(sender, info);
    }
  };

  for (const rawPlanter of planters) {
    const planter = String(rawPlanter ?? '').trim();
    if (!planter) continue;

    // Rank 1: exact normalizeSenderName equality (existing registered-lot behavior)
    const exactKey = normalizeSenderName(planter);
    const exactMatches = exactKey ? exactIndex.get(exactKey) : null;
    if (exactMatches?.length) {
      for (const sender of exactMatches) {
        recordMatch(sender, {
          rank: 1,
          kind: 'exact',
          label: 'Exact',
          matchedPlanter: planter,
        });
      }
      continue;
    }

    // Rank 2: loose-key equality on the full planter string (requires >= 2 words)
    const reportWords = tokenizeLooseName(planter);
    if (reportWords.length >= 2) {
      const looseKey = [...reportWords].sort().join(' ');
      const looseMatches = looseIndex.get(looseKey);
      if (looseMatches?.length) {
        for (const { sender, words: senderWords } of looseMatches) {
          recordMatch(sender, {
            rank: 2,
            kind: 'loose',
            label: formatLooseMatchLabel(reportWords, senderWords),
            matchedPlanter: planter,
          });
        }
        continue;
      }
    }

    // Rank 3: comma-separated multi-planter names (at least 2 parts with >= 2 words)
    if (!planter.includes(',')) continue;
    const validParts = planter
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => ({ part, words: tokenizeLooseName(part) }))
      .filter(({ words }) => words.length >= 2);
    if (validParts.length < 2) continue;

    for (const { part, words } of validParts) {
      const partKey = [...words].sort().join(' ');
      const partMatches = looseIndex.get(partKey);
      if (!partMatches?.length) continue;
      for (const { sender } of partMatches) {
        recordMatch(sender, {
          rank: 3,
          kind: 'part',
          label: `Matched part of the KML name: ${part}`,
          matchedPlanter: planter,
          matchedPart: part,
        });
      }
    }
  }

  return [...matchedBySender.entries()]
    .map(([sender, matchInfo]) => ({ sender, matchInfo }))
    .sort((a, b) => a.matchInfo.rank - b.matchInfo.rank || senderOrder.get(a.sender) - senderOrder.get(b.sender));
}

