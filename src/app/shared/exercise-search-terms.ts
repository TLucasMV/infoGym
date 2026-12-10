import { essencialSearchTerms } from '../core/frango-essencial';

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

const terms = new Map(essencialSearchTerms.map(([name, search]) => [normalize(name), search]));
const aliases: [string, string][] = [
  ['supino', 'bench press'], ['crucifixo', 'chest fly'],
  ['puxada alta', 'lat pulldown'], ['remada curvada', 'bent over row'],
  ['rosca direta', 'curl'], ['rosca martelo', 'hammer curl'],
  ['triceps pulley', 'triceps pushdown'], ['agachamento', 'squat'],
  ['panturrilha', 'calf raise'], ['elevacao pelvica', 'hip thrust'],
  ['mesa flexora', 'lying leg curl'], ['cadeira flexora', 'seated leg curl'],
  ['cadeira extensora', 'leg extension'], ['cadeira abdutora', 'hip abduction'],
  ['cadeira adutora', 'hip adduction']
];
for (const [name, search] of aliases) {
  if (!terms.has(name)) terms.set(name, search);
}

const composable = [
  ['supino', 'bench press'], ['encolhimento', 'shrug'], ['rosca direta', 'curl'],
  ['rosca martelo', 'hammer curl'], ['elevacao lateral', 'lateral raise'],
  ['desenvolvimento', 'shoulder press'], ['agachamento', 'squat'],
  ['stiff', 'stiff leg deadlift']
] as const;
const modifiers = new Map([
  ['inclinado', 'incline'], ['inclinada', 'incline'], ['declinado', 'decline'],
  ['declinada', 'decline'], ['reto', ''], ['reta', ''], ['livre', ''],
  ['sentado', 'seated'], ['sentada', 'seated'], ['halter', 'dumbbell'],
  ['halteres', 'dumbbell'], ['barra', 'barbell'], ['maquina', 'machine'],
  ['smith', 'smith'], ['polia', 'cable']
]);
const connectors = new Set(['com', 'de', 'da', 'do', 'na', 'no', 'em', 'o', 'a']);

export function exerciseSearchTerm(name: string): { query: string; translated: boolean } {
  const original = name.trim();
  const normalized = normalize(original);
  const exact = terms.get(normalized);
  if (exact) return { query: exact, translated: true };

  for (const [movement, english] of composable) {
    if (normalized !== movement && !normalized.startsWith(`${movement} `)) continue;
    const rest = normalized.slice(movement.length).trim().split(' ').filter(Boolean);
    if (rest.some(token => !connectors.has(token) && !modifiers.has(token))) break;
    const translated = rest.map(token => modifiers.get(token)).filter((token): token is string => !!token);
    return { query: [...new Set([...translated, english])].join(' '), translated: true };
  }
  return { query: original, translated: false };
}
