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

  it('reports invalid templates and unrecognized regions', async () => {
    await expectAsync(readCatalogWorkbook(new File(['x'], 'arquivo.csv'), [group], examples))
      .toBeRejectedWithError('Envie uma planilha .xlsx de até 5 MB.');
    const module = await import('exceljs');
    const Workbook = module.Workbook ?? module.default.Workbook;
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Exercícios');
    sheet.addRow(['Exercício', 'Grupo', 'Regiões', 'Equipamento', 'Tipo']);
    sheet.addRow(['Supino', 'Peito', 'Braquial', '', '']);
    const file = new File([await workbook.xlsx.writeBuffer()], 'treino.xlsx');
    await expectAsync(readCatalogWorkbook(file, [group], examples))
      .toBeRejectedWithError(/Linha 2: confira as regiões/);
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
