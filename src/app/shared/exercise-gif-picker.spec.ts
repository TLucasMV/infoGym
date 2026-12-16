import { TestBed } from '@angular/core/testing';
import { ExerciseGifPicker } from './exercise-gif-picker';

describe('ExerciseGifPicker', () => {
  it('prefills a Portuguese exercise search with an editable English suggestion', async () => {
    const fetch = spyOn(window, 'fetch').and.callFake(async () => Response.json([]));
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.componentRef.setInput('exerciseName', 'Supino reto com barra');
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    expect(picker.query()).toBe('barbell bench press');
    expect(picker.suggested()).toBeTrue();
    picker.query.set('bench press');
    await picker.search(true);
    expect(fetch).toHaveBeenCalledWith('/api/exercise-images/search', jasmine.objectContaining({
      body: JSON.stringify({ name: 'bench press' })
    }));
    fixture.destroy();
  });

  it('lets the user select one result and emits a GIF data URL', async () => {
    const fetch = spyOn(window, 'fetch').and.callFake(async input => {
      if (String(input).endsWith('/search')) {
        return Response.json([
          { id: 'one', name: 'Bench press' }, { id: 'two', name: 'Incline bench press' }
        ]);
      }
      return new Response(new Blob(['GIF89a'], { type: 'image/gif' }));
    });
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    picker.query.set('bench press');
    let selected = '';
    picker.selected.subscribe(value => { selected = value; });
    await picker.search(true);
    fixture.detectChanges();
    expect(picker.results().filter(result => result.source === 'exercisedb').length).toBe(2);
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    await picker.select(picker.results().find(result => result.id === 'two' && result.source === 'exercisedb')!);
    expect(selected).toBe('data:image/gif;base64,R0lGODlh');
    expect(fetch).toHaveBeenCalledWith('/api/exercise-images/two', jasmine.any(Object));
    expect(picker.selecting()).toBeFalse();
  });

  it('tries one broader movement term when the provider returns no relevant matches', async () => {
    const fetch = spyOn(window, 'fetch').and.returnValues(
      Promise.resolve(Response.json([{ id: 'unrelated', name: 'dumbbell burpee' }])),
      Promise.resolve(Response.json([{ id: 'shrug', name: 'dumbbell shrug' }]))
    );
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    picker.query.set('dumbbell shrug');
    await picker.search(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.calls.mostRecent().args[1]?.body).toBe(JSON.stringify({ name: 'shrug' }));
    expect(picker.results().filter(result => result.source === 'exercisedb').map(result => result.id)).toEqual(['shrug']);
    expect(picker.broaderQuery()).toBe('shrug');
  });

  it('reports rate limits without retrying and ignores a stale search response', async () => {
    let finish!: (response: Response) => void;
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const first = new Promise<Response>(resolve => { finish = resolve; });
    const fetch = spyOn(window, 'fetch');
    fetch.and.callFake(() => {
      markStarted();
      return fetch.calls.count() === 1 ? first : Promise.resolve(new Response(null, { status: 429 }));
    });
    spyOn(console, 'error');
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    picker.query.set('first');
    const stale = picker.search(true);
    await started;
    picker.query.set('second');
    await picker.search(true);
    finish(Response.json([{ id: 'old', name: 'Old result' }]));
    await stale;
    expect(picker.results()).toEqual([]);
    expect(picker.error()).toContain('Muitas buscas');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('searches the free catalog locally and saves a selected animation offline', async () => {
    const fetch = spyOn(window, 'fetch').and.resolveTo(new Response(
      new Blob(['RIFFtestWEBP'], { type: 'image/webp' })
    ));
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    picker.query.set('barbell incline bench press');
    let selected = '';
    picker.selected.subscribe(value => { selected = value; });
    await picker.search();
    expect(fetch).not.toHaveBeenCalled();
    expect(picker.results()[0].name).toBe('Barbell Incline Bench Press');
    await picker.select(picker.results()[0]);
    expect(fetch.calls.mostRecent().args[0]).toContain('/animations/0047.webp');
    expect(selected).toBe('data:image/webp;base64,UklGRnRlc3RXRUJQ');
    fixture.destroy();
  });

  it('keeps local results visible when the online search fails', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 429 }));
    spyOn(console, 'error');
    const fixture = TestBed.createComponent(ExerciseGifPicker);
    fixture.detectChanges();
    const picker = fixture.componentInstance;
    picker.query.set('barbell incline bench press');
    await picker.search(true);
    expect(picker.results().some(result => result.source === 'open')).toBeTrue();
    expect(picker.error()).toContain('Muitas buscas');
    fixture.destroy();
  });
});
