import { Exercise, TrainingGroup } from './models';
import { Unzip, UnzipInflate, zipSync } from 'fflate';

const headers = ['Exercício', 'Grupo', 'Regiões', 'Equipamento', 'Tipo'];
const categories = new Map([
  ['máquina', 'machine'], ['peso livre', 'free'], ['peso corporal', 'bodyweight']
] as const);

const expandedLimit = 20 * 1024 * 1024;
const entryLimit = 10 * 1024 * 1024;

class WorkbookValidationError extends Error {}

function safeWorkbookArchive(contents: ArrayBuffer): Uint8Array {
  const files: Record<string, Uint8Array> = Object.create(null);
  const names = new Set<string>();
  let total = 0;
  let incomplete = 0;
  let failure: Error | undefined;
  const unzip = new Unzip(file => {
    if (failure) return;
    if (names.size >= 256 || names.has(file.name) || file.name.startsWith('/') ||
        file.name.includes('\\') || file.name.split('/').some(part => part === '.' || part === '..')) {
      failure = new WorkbookValidationError('A planilha contém arquivos internos inválidos ou em excesso.');
      return;
    }
    names.add(file.name);
    if (file.originalSize !== undefined && file.originalSize > entryLimit) {
      failure = new WorkbookValidationError('A planilha é grande demais depois de descompactada.');
      return;
    }
    let size = 0;
    const chunks: Uint8Array[] = [];
    incomplete++;
    file.ondata = (error, chunk, final) => {
      if (error) {
        failure = error;
        return;
      }
      if (failure) return;
      size += chunk.length;
      total += chunk.length;
      if (size > entryLimit || total > expandedLimit) {
        failure = new WorkbookValidationError('A planilha é grande demais depois de descompactada.');
        return;
      }
      chunks.push(chunk);
      if (final) {
        const data = new Uint8Array(size);
        let offset = 0;
        for (const part of chunks) {
          data.set(part, offset);
          offset += part.length;
        }
        if (file.name.toLowerCase().endsWith('.xml') &&
            /<!doctype/i.test(new TextDecoder().decode(data))) {
          failure = new WorkbookValidationError('A planilha contém dados XML não permitidos.');
          return;
        }
        files[file.name] = data;
        incomplete--;
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  const bytes = new Uint8Array(contents);
  for (let offset = 0; offset < bytes.length; offset += 1024) {
    unzip.push(bytes.subarray(offset, Math.min(offset + 1024, bytes.length)), offset + 1024 >= bytes.length);
    if (failure) throw failure;
  }
  if (failure) throw failure;
  if (incomplete || !files['[Content_Types].xml'] || !files['xl/workbook.xml']) {
    throw new WorkbookValidationError('A planilha está incompleta ou não é um arquivo Excel válido.');
  }
  return zipSync(files, { level: 0 });
}

export type ImportedExercise = Omit<Exercise, 'id'>;

async function workbookConstructor(): Promise<typeof import('exceljs').Workbook> {
  const module = await import('exceljs');
  const constructor = module.Workbook ?? module.default?.Workbook;
  if (!constructor) throw new Error('Não foi possível carregar o leitor de planilhas.');
  return constructor;
}

export async function catalogTemplate(): Promise<Blob> {
  const Workbook = await workbookConstructor();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Exercícios');
  sheet.addRow(headers);
  sheet.addRow(['Supino inclinado com halteres', 'Peito', 'Peito superior', 'Halteres', 'Peso livre']);
  sheet.columns.forEach(column => column.width = 28);
  const contents = await workbook.xlsx.writeBuffer();
  return new Blob([contents], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function readCatalogWorkbook(
  file: File,
  groups: TrainingGroup[],
  examples: Exercise[]
): Promise<ImportedExercise[]> {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 5 * 1024 * 1024) {
    throw new Error('Envie uma planilha .xlsx de até 5 MB.');
  }
  const Workbook = await workbookConstructor();
  const workbook = new Workbook();
  let contents: Uint8Array;
  try {
    contents = safeWorkbookArchive(await file.arrayBuffer());
  } catch (error) {
    console.warn('Não foi possível verificar a planilha.', error);
    throw new Error(error instanceof WorkbookValidationError ? error.message :
      'Não conseguimos abrir a planilha. Baixe o modelo e tente novamente.');
  }
  try {
    await workbook.xlsx.load(contents);
  } catch (error) {
    console.warn('Não foi possível ler a planilha.', error);
    throw new Error('Não conseguimos abrir a planilha. Baixe o modelo e tente novamente.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || headers.some((header, index) => sheet.getRow(1).getCell(index + 1).value !== header)) {
    throw new Error('As colunas não correspondem ao modelo. Baixe o modelo e mantenha os cabeçalhos.');
  }
  if (sheet.rowCount > 501) throw new Error('A planilha pode ter no máximo 500 exercícios.');
  const result: ImportedExercise[] = [];
  for (let index = 2; index <= sheet.rowCount; index++) {
    const row = sheet.getRow(index);
    if (row.actualCellCount === 0) continue;
    const values = headers.map((_, column) => row.getCell(column + 1).value);
    if (values.some(value => value != null && typeof value !== 'string')) {
      throw new Error(`Linha ${index}: use apenas texto, sem fórmulas ou números.`);
    }
    const [name, groupName, regionNames, equipment, categoryName] =
      values.map(value => typeof value === 'string' ? value.trim() : '');
    const group = groups.find(item => item.name.localeCompare(groupName, 'pt-BR', { sensitivity: 'base' }) === 0);
    if (!name || !group || !regionNames) {
      throw new Error(`Linha ${index}: informe o exercício, um grupo existente e pelo menos uma região.`);
    }
    const regions = regionNames.split(';').map(value => value.trim()).filter(Boolean);
    const matchedRegions = regions.map(region =>
      group.regions.find(item => item.localeCompare(region, 'pt-BR', { sensitivity: 'base' }) === 0)
    );
    if (!regions.length || matchedRegions.some(region => !region)) {
      throw new Error(`Linha ${index}: confira as regiões do grupo ${group.name} e separe-as com ponto e vírgula.`);
    }
    const category = categoryName ? categories.get(categoryName.toLocaleLowerCase('pt-BR') as 'máquina' | 'peso livre' | 'peso corporal') : undefined;
    if (categoryName && !category) {
      throw new Error(`Linha ${index}: use Máquina, Peso livre ou Peso corporal no tipo de equipamento.`);
    }
    const example = examples.find(item => item.trainingGroupIds?.includes(group.id) &&
      item.targetRegions?.some(region => matchedRegions.includes(region)));
    if (!example) {
      throw new Error(`Linha ${index}: não há referência de músculo para essas regiões. Cadastre o exercício manualmente.`);
    }
    result.push({
      name, trainingGroupIds: [group.id], targetRegions: matchedRegions.filter((region): region is string => !!region),
      muscleGroups: [...example.muscleGroups], movement: example.movement,
      equipment: equipment || undefined, equipmentCategory: category, custom: true
    });
  }
  if (!result.length) throw new Error('A planilha não contém exercícios. Preencha o modelo e tente novamente.');
  return result;
}
