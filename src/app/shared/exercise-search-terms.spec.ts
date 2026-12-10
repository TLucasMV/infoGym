import { essencialSearchTerms } from '../core/frango-essencial';
import { broaderExerciseSearch, rankExerciseResults } from './exercise-result-ranking';
import { exerciseSearchTerm } from './exercise-search-terms';

describe('Portuguese exercise GIF search', () => {
  it('suggests a specific English query for every starter exercise', () => {
    expect(essencialSearchTerms.length).toBe(49);
    for (const [name, query] of essencialSearchTerms) {
      expect(exerciseSearchTerm(name)).withContext(name).toEqual({ query, translated: true });
    }
  });

  it('handles accents, case and combinations without guessing unknown words', () => {
    expect(exerciseSearchTerm('SUPINO INCLINADO COM HALTERES').query).toBe('dumbbell incline bench press');
    expect(exerciseSearchTerm('supino declinado na máquina').query).toBe('decline machine bench press');
    expect(exerciseSearchTerm('cadeira extensora').query).toBe('machine leg extension');
    expect(exerciseSearchTerm('supino especial na máquina')).toEqual({
      query: 'supino especial na máquina', translated: false
    });
    expect(exerciseSearchTerm('bench press')).toEqual({ query: 'bench press', translated: false });
  });

  it('ranks relevant provider results, removes duplicates and keeps at most four', () => {
    const results = [
      { id: '1', name: 'dumbbell burpee' },
      { id: '2', name: 'dumbbell incline shrug' },
      { id: '3', name: 'barbell shrug' },
      { id: '4', name: 'dumbbell shrug' },
      { id: '4', name: 'dumbbell shrug' },
      { id: '5', name: 'dumbbell decline shrug' },
      { id: '6', name: 'dumbbell seated shrug' }
    ];
    const ranked = rankExerciseResults('dumbbell shrug', results);
    expect(ranked[0].id).toBe('4');
    expect(ranked.map(item => item.id)).not.toContain('1');
    expect(ranked.map(item => item.id)).not.toContain('3');
    expect(ranked.length).toBe(4);
    expect(new Set(ranked.map(item => item.id)).size).toBe(4);
    expect(rankExerciseResults('dumbbell fly', [{ id: 'fly', name: 'dumbbell incline flyes' }]).length).toBe(1);
    expect(rankExerciseResults('machine reverse fly', [
      { id: 'band', name: 'band reverse fly' },
      { id: 'lever', name: 'lever reverse fly' }
    ]).map(item => item.id)).toEqual(['lever']);
    expect(rankExerciseResults('dumbbell incline bench press', [
      { id: 'decline', name: 'dumbbell decline bench press' }
    ])).toEqual([]);
    expect(rankExerciseResults('cable triceps pushdown rope', [
      { id: 'bar', name: 'cable triceps pushdown (v-bar)' },
      { id: 'rope', name: 'cable triceps pushdown with rope' }
    ]).map(item => item.id)).toEqual(['rope']);
    expect(rankExerciseResults('dumbbell standing calf raise', [
      { id: 'seated', name: 'dumbbell seated calf raise' },
      { id: 'standing', name: 'dumbbell standing calf raise' }
    ]).map(item => item.id)).toEqual(['standing']);
    expect(rankExerciseResults('cable pushdown straight bar', [
      { id: 'arm', name: 'cable pushdown (straight arm)' },
      { id: 'rope', name: 'cable pushdown (with rope attachment)' },
      { id: 'bar', name: 'cable pushdown with straight bar' }
    ]).map(item => item.id)).toEqual(['bar']);
    expect(rankExerciseResults('barbell curl', [
      { id: 'wrist', name: 'barbell wrist curl' },
      { id: 'reverse', name: 'barbell reverse curl' },
      { id: 'curl', name: 'barbell curl' }
    ]).map(item => item.id)).toEqual(['curl']);
    expect(rankExerciseResults('barbell stiff leg deadlift', [
      { id: 'other', name: 'barbell stiff leg good morning' },
      { id: 'deadlift', name: 'barbell stiff leg deadlift' }
    ]).map(item => item.id)).toEqual(['deadlift']);
    expect(broaderExerciseSearch('dumbbell shrug')).toBe('shrug');
    expect(broaderExerciseSearch('shrug')).toBeUndefined();
  });
});
