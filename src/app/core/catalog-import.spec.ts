import { catalogTemplate, readCatalogWorkbook } from './catalog-import';
import { Exercise, TrainingGroup } from './models';
import { strToU8, zipSync } from 'fflate';

describe('catalog spreadsheet', () => {
  const group: TrainingGroup = {
    id: 'chest', name: 'Peito', regions: ['Peito superior', 'Peito médio'], createdAt: '2025-01-01'
  };
  const examples: Exercise[] = [{
    id: 'example', name: 'Supino', trainingGroupIds: ['chest'], targetRegions: ['Peito superior'],
    muscleGroups: ['chest'], movement: 'push'
  }];

  it('reads the downloadable template and supports multiple regions', async () => {
    const blob = await catalogTemplate();
    const template = new File([blob], 'modelo.xlsx');
    const entries = await readCatalogWorkbook(template, [group], examples);
    expect(entries[0].name).toContain('Supino');
    expect(entries[0].equipmentCategory).toBe('free');

    const module = await import('exceljs');
    const Workbook = module.Workbook ?? module.default.Workbook;
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Exercícios');
    sheet.addRow(['Exercício', 'Grupo', 'Regiões', 'Equipamento', 'Tipo']);
    sheet.addRow(['Supino', 'Peito', 'Peito superior ; Peito médio', '', '']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'treino.xlsx');
    expect((await readCatalogWorkbook(file, [group], examples))[0].targetRegions)
      .toEqual(['Peito superior', 'Peito médio']);
  });

  it('reports invalid templates and accepts new regions without inventing a classification', async () => {
    await expectAsync(readCatalogWorkbook(new File(['x'], 'arquivo.csv'), [group], examples))
      .toBeRejectedWithError('Envie uma planilha .xlsx de até 5 MB.');
    const module = await import('exceljs');
    const Workbook = module.Workbook ?? module.default.Workbook;
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Exercícios');
    sheet.addRow(['Exercício', 'Grupo', 'Regiões', 'Equipamento', 'Tipo']);
    sheet.addRow(['Supino', 'Peito', 'Braquial', '', '']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'treino.xlsx');
    const [entry] = await readCatalogWorkbook(file, [group], []);
    expect(entry.targetRegions).toEqual(['Braquial']);
    expect(entry.importGroup?.name).toBe('Peito');
    expect(entry.muscleGroups).toEqual([]);
    expect(entry.movement).toBe('unclassified');
  });

  it('reuses a matching group among duplicate names and classifies only unambiguous exercises', async () => {
    const groups: TrainingGroup[] = [
      { id: 'back-one', name: 'Costas', regions: ['Dorsal (largura)'], createdAt: '2025-01-01' },
      { id: 'back-two', name: 'Costas', regions: ['Dorsal'], createdAt: '2025-01-01' }
    ];
    const known: Exercise = {
      id: 'example-back', name: 'Puxada', trainingGroupIds: ['back-two'], targetRegions: ['Dorsal'],
      muscleGroups: ['upper-back'], movement: 'pull'
    };
    const module = await import('exceljs');
    const Workbook = module.Workbook ?? module.default.Workbook;
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Exercícios');
    sheet.addRow(['Exercício', 'Grupo', 'Regiões', 'Equipamento', 'Tipo']);
    sheet.addRow(['Puxada', 'Costas', 'Dorsal', 'Polia', 'Máquina']);
    sheet.addRow(['Exercício novo', 'Meu grupo', 'Minha região', '', '']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'treino.xlsx');
    const rows = await readCatalogWorkbook(file, groups, [known]);
    expect(rows[0].trainingGroupIds).toEqual(['back-two']);
    expect(rows[0].muscleGroups).toEqual(['upper-back']);
    expect(rows[1].importGroup?.regions).toEqual(['Minha região']);
    expect(rows[1].movement).toBe('unclassified');
    const ambiguous = await readCatalogWorkbook(file, groups, [
      known, { ...known, id: 'other', muscleGroups: ['chest'], movement: 'push' }
    ]);
    expect(ambiguous[0].muscleGroups).toEqual([]);
    expect(ambiguous[0].movement).toBe('unclassified');
  });

  it('rejects compressed spreadsheets whose expanded contents exceed the limit', async () => {
    const archive = zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(10 * 1024 * 1024 + 1) });
    expect(archive.length).toBeLessThan(5 * 1024 * 1024);
    // The local header's claimed size is untrusted; the decompressed bytes still count.
    new DataView(archive.buffer, archive.byteOffset, archive.byteLength).setUint32(22, 1, true);
    await expectAsync(readCatalogWorkbook(new File([archive], 'grande.xlsx'), [group], examples))
      .toBeRejectedWithError(/grande demais depois de descompactada/);
  });

  it('rejects XML declarations that are not needed by Excel workbooks', async () => {
    const archive = zipSync({
      '[Content_Types].xml': strToU8('<!DOCTYPE root><root/>'),
      'xl/workbook.xml': strToU8('<workbook/>')
    });
    await expectAsync(readCatalogWorkbook(new File([archive], 'invalida.xlsx'), [group], examples))
      .toBeRejectedWithError(/XML não permitidos/);
  });
});
