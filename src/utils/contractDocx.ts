import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { Employee, EmployeeContractDocument } from '../types/hris';
import { contractTypeFullLabel } from './hrisLogic';
import {
  CONTRACT_COMPANY,
  PKO_SUBTITLE,
  parseContractClauses,
  resolveContractIdentity,
  safeContractFileName,
} from './contractText';

type ContractDocSource = Pick<
  EmployeeContractDocument,
  | 'contractNumber'
  | 'introText'
  | 'clauses'
  | 'notes'
  | 'contractType'
  | 'signatureDataUrl'
  | 'consentAt'
  | 'signedAt'
>;

const FONT = 'Times New Roman';
const BODY_SIZE = 22; // 11 pt
const HEADING_SIZE = 24; // 12 pt
const MARGIN = 1134; // 2 cm in twips

function run(text: string, options: { bold?: boolean; italics?: boolean; size?: number } = {}) {
  return new TextRun({
    text,
    font: FONT,
    size: options.size ?? BODY_SIZE,
    bold: options.bold,
    italics: options.italics,
  });
}

function paragraph(
  text: string,
  options: {
    bold?: boolean;
    italics?: boolean;
    size?: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    before?: number;
    after?: number;
    indent?: number;
    hanging?: number;
  } = {}
) {
  return new Paragraph({
    alignment: options.align,
    spacing: { before: options.before ?? 0, after: options.after ?? 100 },
    indent:
      options.indent || options.hanging
        ? { left: options.indent, hanging: options.hanging }
        : undefined,
    children: [
      run(text, {
        bold: options.bold,
        italics: options.italics,
        size: options.size,
      }),
    ],
  });
}

function noBorderTable(rows: TableRow[]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE },
      bottom: { style: BorderStyle.NONE },
      left: { style: BorderStyle.NONE },
      right: { style: BorderStyle.NONE },
      insideHorizontal: { style: BorderStyle.NONE },
      insideVertical: { style: BorderStyle.NONE },
    },
    rows,
  });
}

function signatureImage(dataUrl: string, name: string): Paragraph {
  try {
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 40 },
      children: [
        new ImageRun({
          type: 'png',
          data: dataUrl,
          transformation: { width: 170, height: 60 },
          altText: {
            title: `Tanda tangan ${name}`,
            description: `Tanda tangan elektronik ${name}`,
            name: `Tanda tangan ${name}`,
          },
        }),
      ],
    });
  } catch {
    return paragraph('(Tanda tangan elektronik tersimpan di aplikasi)', {
      italics: true,
      align: AlignmentType.CENTER,
    });
  }
}

function buildChildren(employee: Employee, document: ContractDocSource): Array<Paragraph | Table> {
  const identity = resolveContractIdentity(employee);
  const type = document.contractType ?? employee.contractType;
  const children: Array<Paragraph | Table> = [
    paragraph(contractTypeFullLabel(type), {
      bold: true,
      size: 30,
      align: AlignmentType.CENTER,
      after: 40,
    }),
    paragraph(CONTRACT_COMPANY.name, {
      bold: true,
      size: HEADING_SIZE,
      align: AlignmentType.CENTER,
      after: 20,
    }),
    paragraph(type === 'PKO' ? PKO_SUBTITLE : CONTRACT_COMPANY.tagline, {
      size: 20,
      align: AlignmentType.CENTER,
      after: 240,
    }),
    paragraph('IDENTITAS PARA PIHAK', {
      bold: true,
      size: HEADING_SIZE,
      after: 120,
    }),
    paragraph('PIHAK PERTAMA', { bold: true, after: 40 }),
    paragraph(`Nama : ${CONTRACT_COMPANY.directorName}`, { after: 20 }),
    paragraph(`Jabatan : ${CONTRACT_COMPANY.directorTitle}`, { after: 20 }),
    paragraph(`Bertindak untuk : ${CONTRACT_COMPANY.name}`, { after: 20 }),
    paragraph(`Alamat : ${CONTRACT_COMPANY.address}`, { after: 160 }),
    paragraph('PIHAK KEDUA', { bold: true, after: 40 }),
    paragraph(`Nama : ${identity.name}`, { after: 20 }),
    paragraph(`NIK : ${identity.nik}`, { after: 20 }),
    paragraph(`Alamat : ${identity.address}`, { after: 20 }),
    paragraph(`No. HP : ${identity.phone}`, { after: 20 }),
    paragraph(
      `Posisi sebagai : ${identity.position}${identity.placement ? ` — ${identity.placement}` : ''}`,
      { after: 240 }
    ),
  ];

  if (document.introText.trim()) {
    children.push(paragraph(document.introText.trim(), { align: AlignmentType.JUSTIFIED, after: 160 }));
  }

  for (const article of parseContractClauses(document.clauses)) {
    const heading = article.title
      ? `PASAL ${article.number} - ${article.title}`
      : `PASAL ${article.number}`;
    children.push(
      paragraph(heading, {
        bold: true,
        size: HEADING_SIZE,
        before: 200,
        after: 80,
      })
    );
    for (const body of article.paragraphs) {
      children.push(paragraph(body, { align: AlignmentType.JUSTIFIED, after: 80 }));
    }
    for (let index = 0; index < article.items.length; index += 1) {
      children.push(
        paragraph(`${index + 1}. ${article.items[index]}`, {
          align: AlignmentType.JUSTIFIED,
          indent: 360,
          hanging: 360,
          after: 60,
        })
      );
    }
  }

  if (document.notes.trim()) {
    children.push(
      paragraph('KETENTUAN TAMBAHAN', {
        bold: true,
        size: HEADING_SIZE,
        before: 200,
        after: 80,
      }),
      paragraph(document.notes.trim(), { align: AlignmentType.JUSTIFIED, after: 160 })
    );
  }

  const employeeSignature: Paragraph[] = [];
  if (document.signatureDataUrl) {
    employeeSignature.push(signatureImage(document.signatureDataUrl, identity.name));
  } else {
    employeeSignature.push(paragraph('\u00A0', { after: 40 }));
    employeeSignature.push(paragraph('\u00A0', { after: 40 }));
    employeeSignature.push(paragraph('\u00A0', { after: 40 }));
  }

  const signatureTable = noBorderTable([
    new TableRow({
      children: [
        new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          children: [
            paragraph('PIHAK PERTAMA', { bold: true, align: AlignmentType.CENTER, after: 40 }),
            paragraph(CONTRACT_COMPANY.name, { align: AlignmentType.CENTER, after: 40 }),
            paragraph('Materai 10.000', { align: AlignmentType.CENTER, after: 240 }),
            paragraph('(_________________________)', { align: AlignmentType.CENTER, after: 20 }),
            paragraph(CONTRACT_COMPANY.directorName, {
              bold: true,
              align: AlignmentType.CENTER,
              after: 20,
            }),
          ],
        }),
        new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          children: [
            paragraph('PIHAK KEDUA', { bold: true, align: AlignmentType.CENTER, after: 40 }),
            paragraph(identity.name, { align: AlignmentType.CENTER, after: 40 }),
            ...employeeSignature,
            paragraph('(_________________________)', { align: AlignmentType.CENTER, after: 20 }),
            paragraph(identity.name, { bold: true, align: AlignmentType.CENTER, after: 20 }),
          ],
        }),
      ],
    }),
  ]);
  children.push(
    paragraph('TANDA TANGAN PARA PIHAK', {
      bold: true,
      size: HEADING_SIZE,
      before: 240,
      after: 160,
      align: AlignmentType.CENTER,
    }),
    signatureTable
  );

  if (document.signedAt) {
    children.push(
      paragraph(
        `Ditandatangani secara elektronik oleh ${identity.name} pada ${document.signedAt}.`,
        { italics: true, size: 20, before: 160, after: 40 }
      )
    );
  }
  if (document.consentAt) {
    children.push(
      paragraph(
        `Pihak Kedua menyatakan telah membaca dan menyetujui seluruh isi perjanjian pada ${document.consentAt}.`,
        { italics: true, size: 20, after: 40 }
      )
    );
  }
  if (document.contractNumber) {
    children.push(
      paragraph(`Nomor dokumen: ${document.contractNumber}`, {
        size: 18,
        after: 0,
        align: AlignmentType.CENTER,
      })
    );
  }

  return children;
}

/** Membuat berkas Word (.docx) kontrak untuk satu karyawan. */
export async function buildContractDocx(
  employee: Employee,
  document: ContractDocSource
): Promise<Blob> {
  const doc = new Document({
    creator: 'HRIS PT Sinar Bunga Mas',
    title: `${document.contractType ?? employee.contractType} ${employee.name}`,
    description: 'Perjanjian kerja/kemitraan yang dihasilkan aplikasi HRIS PT Sinar Bunga Mas.',
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
          },
        },
        children: buildChildren(employee, document),
      },
    ],
  });
  return Packer.toBlob(doc);
}

/** Mengunduh kontrak sebagai .docx dan mengembalikan nama berkasnya. */
export async function downloadContractDocx(
  employee: Employee,
  contract: ContractDocSource
): Promise<string> {
  const blob = await buildContractDocx(employee, contract);
  const filename = safeContractFileName(employee, contract);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}
