export interface GifResult {
  id: string;
  name: string;
}

const modifiers = new Set([
  'barbell', 'dumbbell', 'cable', 'machine', 'smith', 'sled', 'bodyweight', 'band',
  'ez', 'bar', 'rope', 'straight', 'seated', 'standing', 'lying',
  'incline', 'decline', 'overhead', 'single', 'arm', 'grip'
]);
const equipment = new Set(['barbell', 'dumbbell', 'cable', 'machine', 'smith', 'sled', 'ez', 'bodyweight', 'band']);

function words(value: string): string[] {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(Boolean).map(word => word === 'lever' ? 'machine' :
      word === 'flyes' || word === 'flies' ? 'fly' :
      word.endsWith('presses') ? word.slice(0, -2) :
      word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word);
}

export function broaderExerciseSearch(query: string): string | undefined {
  const meaningful = words(query).filter(word => !modifiers.has(word));
  const last = meaningful[meaningful.length - 1];
  return last && last.length >= 3 && last !== query.trim().toLowerCase() ? last : undefined;
}

export function rankExerciseResults<T extends GifResult>(query: string, results: T[]): T[] {
  const wanted = [...new Set(words(query))];
  const essential = wanted.filter(word => !modifiers.has(word));
  const wantedEquipment = wanted.filter(word => equipment.has(word));
  const seen = new Set<string>();
  return results.flatMap((result, index) => {
    if (seen.has(result.id)) return [];
    seen.add(result.id);
    const candidate = new Set(words(result.name));
    if (wantedEquipment.length && !wantedEquipment.some(word => candidate.has(word))) return [];
    if ((wanted.includes('incline') && candidate.has('decline')) ||
        (wanted.includes('decline') && candidate.has('incline'))) return [];
    if ((wanted.includes('incline') && !candidate.has('incline')) ||
        (wanted.includes('decline') && !candidate.has('decline'))) return [];
    if ((wanted.includes('seated') && (candidate.has('standing') || candidate.has('lying'))) ||
        (wanted.includes('standing') && (candidate.has('seated') || candidate.has('lying'))) ||
        (wanted.includes('lying') && (candidate.has('seated') || candidate.has('standing')))) return [];
    if (wanted.includes('rope') && !candidate.has('rope')) return [];
    if (wanted.includes('straight') && wanted.includes('bar') &&
        (candidate.has('rope') || (candidate.has('v') && candidate.has('bar')) ||
         (candidate.has('straight') && candidate.has('arm')))) return [];
    if (wanted.includes('lateral') && !wanted.includes('rear') && candidate.has('rear')) return [];
    if (wanted.includes('curl') && !wanted.includes('wrist') && candidate.has('wrist')) return [];
    if (wanted.includes('curl') && !wanted.includes('reverse') && candidate.has('reverse')) return [];
    if (wanted.includes('overhead') && !candidate.has('overhead') &&
        (candidate.has('lying') || candidate.has('incline') || candidate.has('decline'))) return [];
    if (wanted.includes('full') && wanted.includes('squat') && candidate.has('zercher')) return [];
    const matches = wanted.filter(word => candidate.has(word)).length;
    const essentialMatches = essential.filter(word => candidate.has(word)).length;
    if (!matches || (essential.length && (!candidate.has(essential[essential.length - 1]) ||
        essentialMatches < Math.min(2, essential.length)))) return [];
    const score = matches * 10 - Math.max(0, candidate.size - matches) +
      (words(result.name).join(' ') === wanted.join(' ') ? 100 : 0);
    return [{ result, index, score }];
  }).sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4).map(item => item.result);
}
